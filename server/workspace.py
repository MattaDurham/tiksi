"""Private, revisioned workspace and immutable assets shared by this Mac's clients."""
import ctypes
import hashlib
import json
import logging
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess
import sys
import threading
import tempfile
import time
import zipfile
from urllib.parse import parse_qs, unquote, urlsplit

from server.peers import trusted_peer
from server.ranges import Part, byte_range

log = logging.getLogger('tiksi.workspace')
MAX_JSON = 32 * 1024 * 1024
# A save envelope includes shared metadata, portable project slices and, during
# migration, the recovery copy. Each can be valid while their sum exceeds one
# workspace's metadata budget. Keep that budget independent of HTTP transport.
MAX_WORKSPACE_REQUEST = 4 * MAX_JSON
MAX_BLOB = 600 * 1024 * 1024
HASH = re.compile(r'^[a-f0-9]{64}$')
# Pictures saved as files (js/picture-assets.js): a record holds
# `tiksi-picture:<mime>:pic-<sha256>` and the bytes are the blob with that hash.
PICTURE_PREFIX = 'tiksi-picture:'
PICTURE_REF = re.compile(r'^tiksi-picture:([a-z0-9.+-]+/[a-z0-9.+-]+):pic-([a-f0-9]{64})$')
# What this server does beyond the original protocol; clients use only what is listed.
FEATURES = ('picture-files', 'partial-projects', 'partial-properties', 'commit-paths', 'storage-cleanup', 'project-photos')


def picture_refs(value):
    """Every picture reference in a JSON value: asset id -> mime."""
    found, stack = {}, [value]
    while stack:
        item = stack.pop()
        if isinstance(item, str):
            if item.startswith(PICTURE_PREFIX):
                match = PICTURE_REF.match(item)
                if match: found['pic-' + match[2]] = match[1]
        elif isinstance(item, dict): stack.extend(item.values())
        elif isinstance(item, list): stack.extend(item)
    return found


class WorkspaceError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


# Kinds of file "Open on this Mac" hands to the Mac's default app: documents, pictures,
# videos and drawings or models. Anything else (an app, a script, a shortcut, a web page) is
# shown in Finder instead, so a click never launches a program that ended up in the folder.
DOCUMENT_TYPES = frozenset((
    '.pdf', '.txt', '.md', '.rtf', '.rtfd', '.csv', '.tsv', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
    '.pages', '.numbers', '.key', '.odt', '.ods', '.odp',
    '.jpg', '.jpeg', '.png', '.gif', '.heic', '.heif', '.tif', '.tiff', '.webp', '.bmp', '.dng',
    '.mov', '.mp4', '.m4v',
    '.skp', '.dwg', '.dxf', '.ifc', '.usdz', '.glb', '.gltf', '.obj', '.stl', '.ply', '.3dm', '.e57', '.las', '.laz'))


# Finder flags (in a file's or folder's Finder information) that mark an alias, and a folder
# the Mac treats as one item, a package (an app, a plug-in, a document bundle).
IS_ALIAS, HAS_BUNDLE = 0x8000, 0x2000
# The start of an alias file's contents (a bookmark).
ALIAS_START = b'book\0\0\0\0mark'


def finder_flags(target):
    """The Finder flags of a file or folder; 0 when it has none or this is not a Mac."""
    if sys.platform != 'darwin': return 0
    try:
        libc = ctypes.CDLL(None)
        libc.getxattr.restype = ctypes.c_ssize_t
        libc.getxattr.argtypes = (ctypes.c_char_p, ctypes.c_char_p, ctypes.c_void_p, ctypes.c_size_t, ctypes.c_uint32, ctypes.c_int)
        info = ctypes.create_string_buffer(32)
        size = libc.getxattr(os.fsencode(target), b'com.apple.FinderInfo', info, 32, 0, 0)
        return int.from_bytes(info.raw[8:10], 'big') if size >= 10 else 0
    except (OSError, AttributeError, ValueError): return 0


def opens_directly(target, flags=finder_flags):
    """True for a document, or a plain folder (opened in Finder); False for anything to show in
    Finder only: a program, an alias (even one named like a document) or a package folder."""
    target = Path(target)
    marked = flags(target)
    suffix = target.suffix.lower()
    if target.is_dir():
        # A folder named like a bundle (Example.app, Tool.workflow) is a program to the Mac, and
        # so is one marked as a package or holding an app's contents, whatever its name.
        if suffix[1:].isalpha() or marked & HAS_BUNDLE: return False
        return not ((target / 'Contents' / 'Info.plist').exists() or (target / 'Contents' / 'MacOS').exists())
    if suffix not in DOCUMENT_TYPES or marked & IS_ALIAS: return False
    try:
        with open(target, 'rb') as source: start = source.read(len(ALIAS_START))
    except OSError: return False
    return start != ALIAS_START


def open_in_folder(folder, relative, run=subprocess.run):
    """Open a document or folder inside a project folder with the Mac's default app (Finder for
    folders). Any other kind of file is shown in Finder, selected, and not opened.
    Returns the target and 'opened' or 'shown'."""
    if not isinstance(relative, str) or len(relative) > 1024 or '\0' in relative or relative.startswith(('/', '\\')):
        raise WorkspaceError('Invalid project file path')
    parts = Path(relative).parts
    if any(part in ('..',) for part in parts): raise WorkspaceError('Invalid project file path')
    root = Path(folder).resolve()
    target = (root / relative).resolve()
    if not target.is_relative_to(root): raise WorkspaceError('Invalid project file path')
    if not target.exists(): raise WorkspaceError((relative or 'The project folder') + ' is not in the project folder on this Mac', 404)
    action = 'opened' if target == root or opens_directly(target) else 'shown'
    command = ['open', str(target)] if action == 'opened' else ['open', '-R', str(target)]
    try: result = run(command, capture_output=True, text=True, timeout=30)
    except (OSError, subprocess.TimeoutExpired) as error: raise WorkspaceError('Could not open ' + target.name + ': ' + str(error), 422)
    if result.returncode: raise WorkspaceError('Could not open ' + target.name + ': ' + (result.stderr or '').strip()[:300], 422)
    return target, action


BEFORE_SYNC = re.compile(r'\.before-sync-(\d{13}|\d{19})\.skp$')


def prune_before_sync(model, newest=3):
    """Drop a model's superseded before-sync copies, keeping the newest few and the last of each local day.

    Only regular files named exactly as Tiksi names them for this model are considered."""
    copies = []
    for path in model.parent.iterdir():
        match = BEFORE_SYNC.search(path.name)
        if not match or path.name[:match.start()] != model.stem or path.is_symlink() or not path.is_file(): continue
        digits = match[1]   # the server stamps nanoseconds, the browser milliseconds
        copies.append((int(digits) if len(digits) == 19 else int(digits) * 1_000_000, path))
    copies.sort()
    keep = {path for _, path in copies[-newest:]}
    keep.update({time.localtime(stamp // 1_000_000_000)[:3]: path for stamp, path in copies}.values())
    for _, path in copies:
        if path not in keep: path.unlink(missing_ok=True)


def write_whole(destination, data):
    """Write bytes through a spare file of its own (hidden, uniquely named) and rename it into
    place, so the file is whole or unchanged, and two writes at once never share a spare file."""
    destination = Path(destination)
    with tempfile.NamedTemporaryFile(dir=destination.parent, prefix='.' + destination.name + '.', suffix='.tmp', delete=False) as out:
        temp = Path(out.name)
        try: out.write(data); out.flush(); os.fsync(out.fileno())
        except BaseException: out.close(); temp.unlink(missing_ok=True); raise
    try: os.replace(temp, destination)
    except BaseException: temp.unlink(missing_ok=True); raise


def file_state(path):
    """'file' for a regular file, 'missing' when nothing is there, 'unreadable' when the Mac
    cannot even look (no permission, a failing drive)."""
    try: info = os.stat(path)
    except (FileNotFoundError, NotADirectoryError, ValueError): return 'missing'
    except OSError: return 'unreadable'
    return 'file' if stat.S_ISREG(info.st_mode) else 'missing'



def smaller_copy(source, folder, name, longest, run=subprocess.run, keep_original=True):
    """A JPEG copy of the picture `source`, at most `longest` pixels on its longest side, made
    once with the Mac's own image tool (sips) and kept in `folder` as <name>-<longest>.jpg.
    Returns the copy, or `source` itself when it is no bigger and `keep_original` (a browser can
    show it as it is). Raises WorkspaceError 415 when no copy can be made (not a picture, or no
    image tool)."""
    folder = Path(folder); folder.mkdir(parents=True, exist_ok=True)
    made = folder / (name + '-' + str(longest) + '.jpg')
    same = folder / (name + '-' + str(longest) + '.original')
    if made.is_file(): return made
    if keep_original and same.is_file(): return source
    tool = shutil.which('sips') or ('/usr/bin/sips' if Path('/usr/bin/sips').is_file() else None)
    def refused(reason):
        error = WorkspaceError('No smaller copy of this file: ' + reason, 415); error.code = 'no-preview'; return error
    if not tool: raise refused('this Mac has no image tool')
    with PREVIEW_WORK:
        if made.is_file(): return made
        try:
            found = run([tool, '-g', 'pixelWidth', '-g', 'pixelHeight', str(source)], capture_output=True, text=True, timeout=60)
            sizes = [int(v) for v in re.findall(r'pixel(?:Width|Height): (\d+)', found.stdout)]
            if found.returncode or len(sizes) != 2: raise refused('it is not a picture')
            if keep_original and max(sizes) <= longest:
                same.touch(); return source
            with tempfile.NamedTemporaryFile(dir=folder, prefix='.', suffix='.jpg', delete=False) as out: temp = Path(out.name)
            try:
                done = run([tool, *(['-Z', str(longest)] if max(sizes) > longest else []), '-s', 'format', 'jpeg', '-s', 'formatOptions', '80', str(source), '--out', str(temp)], capture_output=True, text=True, timeout=120)
                if done.returncode or not temp.is_file() or not temp.stat().st_size: raise refused('the picture could not be read')
                os.replace(temp, made)
            finally: temp.unlink(missing_ok=True)
        except (OSError, subprocess.TimeoutExpired, ValueError): raise refused('the image tool did not answer')
    return made

# What a clean-up asked for by the owner offers to remove (nothing is removed on its own): of the
# saved catalog copies, all but every recent save, one a day, then one a month; and stored
# originals nothing kept refers to and nobody has sent or been told about for BLOB_GRACE.
KEEP_SAVES = 50
DAILY_DAYS = 90
BLOB_GRACE = 30 * 86400
# Smaller copies of stored pictures, made on the Mac for a phone (longest side in pixels).
PREVIEW_SIZES = (256, 512, 1024, 2048)
PREVIEW_WORK = threading.BoundedSemaphore(2)
# Save ids the Mac remembers having committed (newest kept), with the revision each commit made.
KEEP_SAVE_IDS = 2000
# An original sent in pieces: each piece at most this big; at most MAX_UPLOADS unfinished at once,
# declaring at most UPLOAD_TOTAL between them; one with no piece for UPLOAD_KEEP is dropped (the
# page can send it again); a piece is refused when it would leave less than DISK_RESERVE free.
MAX_PIECE = 64 * 1024 * 1024
MAX_UPLOADS = 32
UPLOAD_TOTAL = 8 * 1024 ** 3
UPLOAD_KEEP = 7 * 86400
DISK_RESERVE = 1024 ** 3
REVISION_COPY = re.compile(r'^(\d+)\.json$')


def thinned_copies(copies, now=None):
    """Of saved catalog copies [(revision, mtime, name)], the names a clean-up may remove: all but
    the newest KEEP_SAVES, the newest of each day for DAILY_DAYS, and the newest of each month."""
    now = time.time() if now is None else now
    kept, out = set(), []
    for index, (revision, mtime, name) in enumerate(sorted(copies, reverse=True)):
        day = time.strftime('%Y-%m-%d', time.localtime(mtime))
        bucket = ('day', day) if now - mtime <= DAILY_DAYS * 86400 else ('month', day[:7])
        if index < KEEP_SAVES or bucket not in kept: kept.add(bucket)
        else: out.append(name)
    return out


RECORDS = ('manifest.json', 'workspace.json')


def clone(source, destination):
    """Copy source to a new file destination. On the Mac's own disks (APFS) this is a clone: the
    copy shares the original's data until one of them is written, so it costs nothing."""
    if sys.platform == 'darwin':
        try:
            libc = ctypes.CDLL(None, use_errno=True)
            libc.clonefile.argtypes = (ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint32)
            if libc.clonefile(os.fsencode(source), os.fsencode(destination), 0) == 0: return True
        except (OSError, AttributeError): pass
    shutil.copyfile(source, destination)
    return False


def replace_in_place(records, belongs, replacement):
    """records with those that belong replaced by replacement, at the place of the first of them."""
    out, placed = [], False
    for record in records:
        if not belongs(record): out.append(record)
        elif not placed: out.extend(replacement); placed = True
    if not placed: out.extend(replacement)
    return out


def project_file_base(name):
    """A property's name as a file name: no path or reserved characters, at most 80 long."""
    return re.sub(r'[\\/:*?"<>|\x00-\x1f]', ' ', str(name)).strip(' .')[:80] or 'Project'


class Piece:
    """A request body of a known length, read at most to that length; what is left of it can be
    read and thrown away."""
    def __init__(self, source, length): self.source, self.left = source, length

    def read(self, amount):
        if not self.left: return b''
        data = self.source.read(min(amount, self.left))
        self.left -= len(data)
        if not data: self.left = 0
        return data

    def discard_rest(self):
        try:
            while self.read(1024 * 1024): pass
        except OSError: self.left = 0


class WorkspaceService:
    run = staticmethod(subprocess.run)

    def __init__(self, root, projects_dir=None):
        # Set by the server that serves the app (tools/serve.py): the fingerprint of its files.
        self.code_version = None
        # Set by that server too: restart(force) starts it again with the code now in its folder,
        # and the page offers RESTART TIKSI only when it is set.
        self.restart = None
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        (self.root / 'blobs').mkdir(exist_ok=True)
        (self.root / 'history').mkdir(exist_ok=True)
        (self.root / 'uploads').mkdir(exist_ok=True)
        self.lock = threading.RLock()
        self.upload_locks = {}
        # Held while an upload checks for room and takes its place, so two starting at once
        # cannot both take the last one.
        self.upload_room = threading.Lock()
        self.jobs = 0
        self.token = secrets.token_urlsafe(32)
        identity = self.root / 'identity'
        if not identity.exists(): identity.write_text(secrets.token_hex(16), encoding='utf-8')
        self.identity = identity.read_text(encoding='utf-8').strip()
        self.path = self.root / 'current.json'
        self.projects_dir = Path(projects_dir or self.root / 'projects').resolve()
        self.projects_dir.mkdir(parents=True, exist_ok=True)
        self.stamps = {}
        self.recover()
        # A damaged store must fail visibly, never become an empty workspace.
        self.state = json.loads(self.path.read_text(encoding='utf-8')) if self.path.exists() else {'revision': 0, 'data': None, 'assets': {}}
        self.paths = self.state.get('paths', {})
        # Registered projects whose file is missing or cannot be read: id -> (path, reason).
        # Only these are left out; every other project keeps loading and saving. Kept with the
        # catalog, so a restart with the same file still missing is no change.
        self.unavailable = {i: tuple(v) for i, v in (self.state.get('unavailable') or {}).items()}
        # Project files as this server last wrote or read them: path -> [mtime_ns, size]. A file
        # that still matches at start is not fingerprinted again, original by original.
        self.known = {name: tuple(v) for name, v in (self.state.get('stamps') or {}).items()}
        # Unreadable registered files and their (mtime, size), so one is not re-read every poll.
        self.unreadable = {}
        self.has_pictures = bool(picture_refs(self.state.get('data')))
        self.stamps = {}
        self.parts = {}
        self.part_assets = {}
        # Where a property made from a picked folder will be kept, until its first save writes it.
        self.planned = {}
        self.refresh()
        self.expire_uploads()

    def active_jobs(self):
        return self.jobs

    def plan_destination(self, identifier, folder, name):
        """Name the file a property not saved yet will be written to on its first save:
        <folder>/<name>.tiksi. Nothing is written here. A property that already has a file keeps it."""
        if not isinstance(identifier, str) or not 0 < len(identifier) <= 160: raise WorkspaceError('Invalid property')
        with self.lock:
            if identifier in self.paths or identifier in self.state.get('archived', {}): raise WorkspaceError('This property already has a project file', 409)
            base = project_file_base(name)
            taken = {str(Path(p)) for p in list(self.paths.values()) + list(self.state.get('archived', {}).values()) + [v for k, v in self.planned.items() if k != identifier]}
            dest = Path(folder) / (base + '.tiksi')
            count = 1
            # An earlier project file in the same folder is never overwritten.
            while dest.exists() or str(dest) in taken:
                count += 1
                dest = Path(folder) / (base + ' ' + str(count) + '.tiksi')
            self.planned[identifier] = str(dest)
            while len(self.planned) > 64: self.planned.pop(next(iter(self.planned)))
            return str(dest)

    def project_folder(self, identifier):
        # A project file sits in its folder, or in that folder's Tiksi/ subfolder (see refresh).
        folder = Path(self.paths[identifier]).parent
        return folder.parent if folder.name == 'Tiksi' else folder

    def set_aside(self, note, kind):
        """Move an unreadable note into the history folder, kept for inspection, never deleted."""
        aside = self.root / 'history' / ('unreadable-' + kind + '-' + str(time.time_ns()) + '.json')
        os.replace(note, aside)
        log.warning('An unreadable %s was set aside as %s; the project files were not changed by it.', kind.replace('-', ' '), aside)

    @staticmethod
    def read_pairs(files):
        if not isinstance(files, list) or not all(
                isinstance(pair, list) and len(pair) == 2 and all(isinstance(item, str) for item in pair) for pair in files):
            raise ValueError('unexpected file list')
        return files

    def place_files(self, files):
        """Move each finished spare file over its project file. A pair whose spare file and
        project file are both missing (the drive they are on is not mounted, say) is not done
        yet: it is returned, to be done when they appear."""
        left = []
        for source, destination in files:
            if Path(source).exists():
                os.replace(source, destination)
                self.stamps.pop(destination, None)
            # A spare file that is gone while its project file is there was already moved into place.
            elif not Path(destination).exists(): left.append([source, destination])
        return left

    def keep_unplaced(self, left):
        """Record pairs still to be done, together with any recorded earlier."""
        note = self.root / 'pending-files.json'
        held = []
        if note.exists():
            try: held = self.read_pairs(json.loads(note.read_text(encoding='utf-8')))
            except (ValueError, TypeError, UnicodeDecodeError): self.set_aside(note, 'file-note')
        pairs = held + [pair for pair in left if pair not in held]
        if pairs: write_whole(note, json.dumps(pairs).encode('utf-8'))
        elif note.exists(): note.unlink()

    def finish_files(self):
        """Finish the moves an earlier save could not do because their drive was not mounted."""
        note = self.root / 'pending-files.json'
        if not note.exists(): return
        try: pairs = self.read_pairs(json.loads(note.read_text(encoding='utf-8')))
        except (ValueError, TypeError, UnicodeDecodeError):
            self.set_aside(note, 'file-note'); return
        left = self.place_files(pairs)
        if left == pairs: return
        if left: write_whole(note, json.dumps(left).encode('utf-8'))
        else: note.unlink()
        log.info('Finished %d project file move(s) left from an earlier save.', len(pairs) - len(left))

    def recover(self):
        journal = self.root / 'pending.json'
        if not journal.exists(): return False
        try:
            pending = json.loads(journal.read_text(encoding='utf-8'))
            files = self.read_pairs(pending['files'])
            if not isinstance(pending['state'], dict): raise ValueError('unexpected save note')
        except (ValueError, KeyError, TypeError, UnicodeDecodeError):
            # The note is complete before any project file is replaced, so a note that cannot
            # be read means that save never started: every project file is as it was. The
            # note is kept for inspection, and so are the save's spare files.
            self.set_aside(journal, 'save-note')
            return False
        left = self.place_files(files)
        temp = self.root / 'current.tmp'
        with temp.open('w', encoding='utf-8') as out:
            json.dump(pending['state'], out); out.flush(); os.fsync(out.fileno())
        os.replace(temp, self.path)
        # Moves that could not be done yet are recorded before the note goes, and done when
        # their files appear; until then the project shows as unavailable.
        if left:
            self.keep_unplaced(left)
            log.warning('%d project file(s) from the last save are on a drive or folder that is not there; they are moved into place when it is.', len(left))
        journal.unlink()
        return True

    def refresh(self):
        """Project bundles, including external edits, outrank the cached catalog."""
        if self.recover():
            self.state = json.loads(self.path.read_text(encoding='utf-8'))
            self.paths = self.state['paths']
            self.stamps, self.parts, self.part_assets = {}, {}, {}
            self.known = {name: tuple(v) for name, v in (self.state.get('stamps') or {}).items()}
        self.finish_files()
        # A registered file that is not there, or cannot be looked at, marks only its own
        # project unavailable.
        unavailable = {}
        for i, name in self.paths.items():
            found = file_state(name)
            if found != 'file': unavailable[i] = (name, found)
        # If the same project turns up at another path the server scans, that path takes its
        # place, but only when the missing file's folder is still there (it was moved or
        # renamed) or it was in the projects folder. When the folder is gone too, as when the
        # drive it is on is not mounted, the project waits for it.
        replaceable = {i for i, (name, reason) in unavailable.items() if reason == 'missing' and self.moved_away(name)}
        registered = {name: i for i, name in self.paths.items()}
        candidates = set(self.paths.values())
        for directory in (self.projects_dir, *[p for p in self.projects_dir.iterdir() if p.is_dir()]):
            candidates.update(str(p) for p in directory.glob('*.tiksi'))
            candidates.update(str(p) for p in (directory / 'Tiksi').glob('*.tiksi'))
        changed = False
        before = None
        for name in sorted(candidates):
            path = Path(name)
            if file_state(name) != 'file': continue
            stamp = None
            try:
                found = path.stat()
                stamp = (found.st_mtime_ns, found.st_size)
                if name in registered and self.unreadable.get(name) == stamp:
                    unavailable[registered[name]] = (name, 'unreadable'); continue
                if self.stamps.get(name) == stamp: continue
                with zipfile.ZipFile(path) as archive:
                    info = archive.getinfo('workspace.json')
                    if info.file_size > MAX_JSON: raise WorkspaceError('Project metadata exceeds 32 MB', 413)
                    data = json.loads(archive.read(info))
                    if not isinstance(data, dict): raise ValueError('Project metadata is not an object')
                    for key in ('projects', 'materials', 'products'):
                        records = data.get(key, [])
                        if not isinstance(records, list) or not all(isinstance(r, dict) and (key == 'projects' or 'id' in r) for r in records):
                            raise ValueError('Project ' + key + ' are not a list of records')
                    props = data.get('properties', [])
                    if len(props) != 1 or not isinstance(props[0], dict) or not isinstance(props[0].get('id'), str): continue
                    identifier = props[0]['id']
                    if identifier in self.state.get('archived', {}): continue
                    # Explicitly registered file wins over a duplicate backup in another folder,
                    # unless the registered file is gone: then this copy is where it went.
                    if identifier in self.paths and self.paths[identifier] != name and identifier not in replaceable: continue
                    if archive.getinfo('manifest.json').file_size > MAX_JSON: raise WorkspaceError('Project manifest exceeds 32 MB', 413)
                    manifest = json.loads(archive.read('manifest.json'))
                    members = manifest.get('files', [])
                    if len(members) > 10000: raise WorkspaceError('Project contains too many original files', 413)
                    if sum(archive.getinfo(item['path']).file_size for item in members) > 4 * 1024 ** 3: raise WorkspaceError('Project originals exceed 4 GB', 413)
                    assets = {}
                    # This server wrote or read the file at exactly this time and size, so the
                    # fingerprints in its manifest are the ones it checked then.
                    trusted = self.known.get(name) == stamp
                    for item in members:
                        member = archive.getinfo(item['path'])
                        if member.file_size > MAX_BLOB: raise WorkspaceError('Project asset exceeds 600 MB', 413)
                        held = self.root / 'blobs' / str(item.get('hash', ''))
                        if trusted and HASH.fullmatch(str(item.get('hash', ''))) and held.is_file() and held.stat().st_size == member.file_size:
                            digest, size = item['hash'], member.file_size
                        else: digest, size = self.store_member(archive, member)
                        assets[item['id']] = {k: v for k, v in item.items() if k in ('name', 'format', 'mime', 'kind')}
                        assets[item['id']].update(hash=digest, size=size)
            except (zipfile.BadZipFile, KeyError, ValueError, AttributeError, TypeError, OSError) as error:
                # The file is left exactly as it is, and only its own project is set aside. A
                # file whose contents are wrong is read again only once it changes; one the Mac
                # could not read (permission, a failing drive) is tried again on the next look.
                if name in registered:
                    unavailable[registered[name]] = (name, 'unreadable')
                    if stamp is not None and not isinstance(error, OSError): self.unreadable[name] = stamp
                continue
            self.unreadable.pop(name, None)
            unavailable.pop(identifier, None)
            # Whether anything really changed is decided at the end, against the catalog as it was.
            if before is None: before = json.dumps([self.state['data'], self.state['assets'], self.paths], sort_keys=True)
            current = self.state['data']
            if current is None:
                current = {**data, 'properties': [], 'projects': [], 'materials': [], 'products': []}
                self.state['data'] = current
            # A property read again keeps its place in the list; a new one goes at the end.
            current['properties'] = replace_in_place(current['properties'], lambda p: p['id'] == identifier, props)
            current['projects'] = replace_in_place(current['projects'], lambda p: p.get('propertyId') == identifier, data.get('projects', []))
            for key in ('materials', 'products'):
                records = {r['id']: r for r in current[key]}
                records.update({r['id']: r for r in data.get(key, [])})
                current[key] = list(records.values())
            self.state['assets'].update(assets)
            self.paths[identifier] = name
            self.parts[identifier] = data
            self.part_assets[identifier] = assets
            self.stamps[name] = stamp
            self.known[name] = stamp
            changed = True
        if changed and before == json.dumps([self.state['data'], self.state['assets'], self.paths], sort_keys=True):
            # Files read again (after a restart, say) with the same contents: devices need not reload.
            self.persist_catalog()
            changed = False
        for identifier, (name, _) in unavailable.items():
            # Read again in full when it comes back, even with the same time and size.
            self.stamps.pop(name, None)
        if unavailable != self.unavailable:
            # Every device sees the change on its next poll: the project leaves, or returns.
            self.unavailable = unavailable
            changed = True
        if changed:
            self.state['revision'] += 1
            self.has_pictures = bool(picture_refs(self.state['data']))
            self.persist_catalog()

    def moved_away(self, name):
        """True when a missing project file's folder is still there, or the file was in the
        projects folder: then a copy found elsewhere is where it went."""
        old = Path(name)
        try: return old.parent.is_dir() or old.is_relative_to(self.projects_dir)
        except (OSError, ValueError): return False

    def persist_catalog(self):
        self.state['paths'] = self.paths
        self.state['unavailable'] = {i: list(v) for i, v in self.unavailable.items()}
        live = set(self.paths.values())
        self.state['stamps'] = {name: list(v) for name, v in self.known.items() if name in live}
        temp = self.root / 'current.tmp'
        with temp.open('w', encoding='utf-8') as out:
            json.dump(self.state, out, ensure_ascii=False)
            out.flush()
            os.fsync(out.fileno())
        os.replace(temp, self.path)

    def cleanup_plan(self, now=None):
        """What a clean-up would remove, and nothing more. Saved catalog copies beyond the thinning
        rule, except the newest copy that holds each property (a project whose file is missing is
        left out of later saves, so its last copies may be all that is left of its record). Stored
        originals that nothing kept refers to: not the catalog, not a project file as last read,
        not any copy that stays, not an unavailable project, and not one sent or asked about in the
        last BLOB_GRACE. Every project file holds its own originals, so the store is a cache of them."""
        now = time.time() if now is None else now
        # Copies are never thinned on their own, so there can be thousands: each is read alone and
        # only its property ids and the hashes of its originals are kept, never the copy itself.
        def hashes(assets):
            return {a['hash'] for a in (assets.values() if isinstance(assets, dict) else ()) if isinstance(a, dict) and isinstance(a.get('hash'), str)}
        def properties(value):
            data = value.get('data') if isinstance(value, dict) else None
            return {p.get('id') for p in (data or {}).get('properties', []) if isinstance(p, dict)}
        copies, read = [], {}
        for path in (self.root / 'history').glob('*.json'):
            try: value = json.loads(path.read_text(encoding='utf-8'))
            except (OSError, ValueError): value = None
            read[path.name] = (properties(value), hashes(value.get('assets'))) if isinstance(value, dict) else None
            del value
            match = REVISION_COPY.match(path.name)
            if match:
                try: copies.append((int(match[1]), path.stat().st_mtime, path.name))
                except OSError: continue
        newest = {}
        for revision, _, name in sorted(copies):
            for identifier in (read.get(name) or (set(),))[0]: newest[identifier] = name
        thin = [name for name in thinned_copies(copies, now) if name not in set(newest.values())]
        wanted = set()
        def take(assets): wanted.update(hashes(assets))
        for name, value in read.items():
            if name not in thin and value: wanted.update(value[1])
        with self.lock:
            take(self.state.get('assets'))
            for assets in self.part_assets.values(): take(assets)
        originals = []
        for path in (self.root / 'blobs').iterdir():
            if not HASH.fullmatch(path.name) or path.name in wanted: continue
            try:
                found = path.stat()
                if now - found.st_mtime >= BLOB_GRACE: originals.append((path.name, found.st_size))
            except OSError: continue
        size = lambda name: (self.root / 'history' / name).stat().st_size if (self.root / 'history' / name).exists() else 0
        plan = {'copies': sorted(({'name': n, 'bytes': size(n)} for n in thin), key=lambda c: c['name']),
                'originals': sorted(({'hash': h, 'bytes': b} for h, b in originals), key=lambda o: o['hash'])}
        plan['count'] = len(plan['copies']) + len(plan['originals'])
        plan['bytes'] = sum(c['bytes'] for c in plan['copies']) + sum(o['bytes'] for o in plan['originals'])
        return plan

    def cleanup(self, asked):
        """Remove what cleanup_plan lists, only when asked with exactly that list (the copies'
        names and the originals' hashes). If anything changed since it was listed, nothing is
        removed and the new list is returned to be confirmed again."""
        if not isinstance(asked, dict) or not isinstance(asked.get('copies'), list) or not isinstance(asked.get('originals'), list):
            raise WorkspaceError('Send back the list to remove: {"copies": [names], "originals": [hashes]}')
        with self.lock:
            plan = self.cleanup_plan()
            if sorted(map(str, asked['copies'])) != [c['name'] for c in plan['copies']] or sorted(map(str, asked['originals'])) != [o['hash'] for o in plan['originals']]:
                error = WorkspaceError('What can be removed changed since it was listed; nothing was removed. Look at the new list.', 409)
                error.code, error.plan = 'cleanup-changed', plan
                raise error
            for copy in plan['copies']: (self.root / 'history' / copy['name']).unlink(missing_ok=True)
            for original in plan['originals']: (self.root / 'blobs' / original['hash']).unlink(missing_ok=True)
            previews = self.root / 'previews'
            for path in (previews.iterdir() if previews.is_dir() else ()):
                if not (self.root / 'blobs' / path.name.split('-')[0]).is_file(): path.unlink(missing_ok=True)
        log.info('Clean-up asked for: removed %d catalog copies and %d stored originals (%d bytes).', len(plan['copies']), len(plan['originals']), plan['bytes'])
        return {'removed': plan['count'], 'bytes': plan['bytes'], 'copies': len(plan['copies']), 'originals': len(plan['originals'])}

    def held(self, digest):
        """True when the Mac holds this original; its time is refreshed, so a clean-up does not take
        away something a page was just told is here."""
        path = self.root / 'blobs' / digest
        try: os.utime(path)
        except OSError: return False
        return path.is_file()

    def expire_uploads(self, now=None):
        """Drop unfinished uploads that have had no piece for UPLOAD_KEEP (note and part together)."""
        now = time.time() if now is None else now
        folder = self.root / 'uploads'
        for note in folder.glob('*.json'):
            part = note.with_suffix('.part')
            try: newest = max(p.stat().st_mtime for p in (note, part) if p.exists())
            except (OSError, ValueError): continue
            if now - newest >= UPLOAD_KEEP:
                part.unlink(missing_ok=True); note.unlink(missing_ok=True)
        for part in folder.glob('*.part'):
            if not part.with_suffix('.json').exists(): part.unlink(missing_ok=True)

    def preview(self, digest, longest):
        """A JPEG copy of a stored picture, at most longest pixels on its longest side, made once
        with the Mac's own image tool (sips) and kept. Returns the copy's path, or the original's
        when the picture is no bigger than that. Raises WorkspaceError 415 when no copy can be
        made (not a picture, or no image tool), so the page falls back to the original."""
        source = self.root / 'blobs' / digest
        if not source.is_file(): raise WorkspaceError('Asset not found', 404)
        return smaller_copy(source, self.root / 'previews', digest, longest, self.run)

    def upload_state(self, digest):
        """How far an original sent in pieces has come: (received bytes, declared size or None)."""
        part, note = self.root / 'uploads' / (digest + '.part'), self.root / 'uploads' / (digest + '.json')
        try: size = json.loads(note.read_text(encoding='utf-8')).get('size')
        except (OSError, ValueError, AttributeError): size = None
        received = part.stat().st_size if part.is_file() and isinstance(size, int) else 0
        return received, size if isinstance(size, int) else None

    def upload_piece(self, digest, size, offset, body, length):
        """Add one piece of an original to its upload. The piece must start where the upload has
        got to; whatever of it arrives is kept even if the connection breaks, so the next piece
        continues from there. Once every byte is in, the whole is checked against its hash and
        becomes a stored original. Returns (received, size, done)."""
        if not HASH.fullmatch(digest): raise WorkspaceError('Invalid hash', 404)
        if not 0 < size <= MAX_BLOB: raise WorkspaceError('An original must be between 1 byte and 600 MB', 413)
        if self.held(digest): return size, size, True
        with self.lock: guard = self.upload_locks.setdefault(digest, threading.Lock())
        if not guard.acquire(blocking=False): raise WorkspaceError('This original is being sent from another page; ask again in a moment', 409)
        try:
            part, note = self.root / 'uploads' / (digest + '.part'), self.root / 'uploads' / (digest + '.json')
            received, declared = self.upload_state(digest)
            if declared != size:
                # A new upload, or one that changed its declared size: it starts again, if there is room.
                with self.upload_room:
                    self.expire_uploads()
                    others = [n for n in (self.root / 'uploads').glob('*.json') if n != note]
                    total = sum(self.upload_state(n.stem)[1] or 0 for n in others) + size
                    if len(others) >= MAX_UPLOADS or total > UPLOAD_TOTAL:
                        raise WorkspaceError('The Mac already has %d unfinished uploads declaring %d MB; finish or wait for those first' % (len(others), (total - size) // 2 ** 20), 429)
                    part.unlink(missing_ok=True); received = 0
                    write_whole(note, json.dumps({'size': size}).encode('utf-8'))
            if offset != received:
                error = WorkspaceError('The upload has ' + str(received) + ' bytes; send from there', 409)
                error.code, error.received = 'upload-offset', received
                raise error
            if received + length > size: raise WorkspaceError('The piece goes beyond the declared size', 413)
            if length:
                if shutil.disk_usage(self.root).free < length + DISK_RESERVE:
                    raise WorkspaceError("The Mac's disk is nearly full; this piece was not accepted. Make room on the Mac and send it again", 507)
                with part.open('ab') as out:
                    try:
                        left = length
                        while left:
                            chunk = body.read(min(1024 * 1024, left))
                            if not chunk: raise WorkspaceError('Upload was truncated; ask how far it got and send the rest')
                            out.write(chunk); left -= len(chunk)
                    finally: out.flush(); os.fsync(out.fileno())
                received = part.stat().st_size
                # A slow upload stays as long as pieces keep arriving.
                os.utime(note)
            # An empty piece on a part that is already whole (the Mac stopped before checking it)
            # finishes the upload as the last piece would have.
            if received < size: return received, size, False
            self.finish_upload(digest)
            return size, size, True
        finally:
            guard.release()
            with self.lock:
                if not guard.locked(): self.upload_locks.pop(digest, None)

    def finish_upload(self, digest):
        """Check a whole upload against its hash: it becomes a stored original, or on a mismatch
        it is cleared and 422 raised. The caller holds the upload's guard."""
        part, note = self.root / 'uploads' / (digest + '.part'), self.root / 'uploads' / (digest + '.json')
        digest_found = hashlib.sha256()
        with part.open('rb') as source:
            while chunk := source.read(1024 * 1024): digest_found.update(chunk)
        if digest_found.hexdigest() != digest:
            part.unlink(missing_ok=True); note.unlink(missing_ok=True)
            raise WorkspaceError('The upload does not match its hash; send it again from the start', 422)
        os.replace(part, self.root / 'blobs' / digest)
        note.unlink(missing_ok=True)

    def upload_status(self, digest):
        """How far an upload has come, as (received, size, done). A part already whole (the Mac
        stopped between its last piece and the hash check) is checked now: it becomes a stored
        original, or on a mismatch it is cleared and the upload starts again from nothing."""
        if self.held(digest):
            size = (self.root / 'blobs' / digest).stat().st_size
            return size, size, True
        received, size = self.upload_state(digest)
        if size is None or received != size: return received, size, False
        with self.lock: guard = self.upload_locks.setdefault(digest, threading.Lock())
        if not guard.acquire(blocking=False): return received, size, False
        try:
            if self.held(digest): return size, size, True
            received, size = self.upload_state(digest)
            if size is None or received != size: return received, size, False
            try: self.finish_upload(digest)
            except WorkspaceError: return 0, None, False
            return size, size, True
        finally:
            guard.release()
            with self.lock:
                if not guard.locked(): self.upload_locks.pop(digest, None)

    def store_member(self, archive, member):
        """Fingerprint one original in a project file; copy it into the blob store only when the
        store does not hold it yet."""
        digest = hashlib.sha256()
        with archive.open(member) as source:
            while chunk := source.read(1024 * 1024): digest.update(chunk)
        held = self.root / 'blobs' / digest.hexdigest()
        if held.is_file() and held.stat().st_size == member.file_size:
            self.held(digest.hexdigest()); return digest.hexdigest(), member.file_size
        with archive.open(member) as source: return self.store_blob(source)

    def store_blob(self, source):
        digest = hashlib.sha256()
        size = 0
        temp = None
        try:
            with tempfile.NamedTemporaryFile(dir=self.root / 'blobs', delete=False) as out:
                temp = Path(out.name)
                while chunk := source.read(1024 * 1024):
                    size += len(chunk)
                    if size > MAX_BLOB: raise WorkspaceError('Asset exceeds 600 MB', 413)
                    digest.update(chunk)
                    out.write(chunk)
                out.flush()
                os.fsync(out.fileno())
            result = digest.hexdigest()
            dest = self.root / 'blobs' / result
            if dest.exists():
                temp.unlink(); self.held(result)
            else: os.replace(temp, dest)
            return result, size
        finally:
            if temp is not None and temp.exists(): temp.unlink()

    def picture_assets(self, data, assets):
        """Manifest entries for every picture `data` references; each file must be stored."""
        entries = {}
        for identifier, mime in picture_refs(data).items():
            digest = identifier.removeprefix('pic-')
            path = self.root / 'blobs' / digest
            if not path.is_file(): raise WorkspaceError('Upload every referenced picture before saving')
            given = assets.get(identifier)
            if given is not None and (not isinstance(given, dict) or given.get('hash') != digest): raise WorkspaceError('Invalid picture reference')
            entries[identifier] = {'mime': mime, 'kind': 'picture', **(given or {}), 'hash': digest, 'size': path.stat().st_size}
        return entries

    def unavailable_projects(self):
        """What the page is told about each project left out: its name, the path, and why."""
        names = {p.get('id'): p.get('name') for p in (self.state.get('data') or {}).get('properties', []) if isinstance(p, dict)}
        out = []
        for identifier, (path, reason) in sorted(self.unavailable.items()):
            name = names.get(identifier) or Path(path).stem
            if reason == 'missing': message = name + ': the project file is not at ' + path + '. Put it back, or reconnect the drive it is on; the other projects keep saving.'
            else: message = name + ': the project file at ' + path + ' cannot be read. It has been left exactly as it is; the other projects keep saving.'
            out.append({'id': identifier, 'name': name, 'path': path, 'reason': reason, 'message': message})
        return out

    def visible_paths(self):
        return {i: name for i, name in self.paths.items() if i not in self.unavailable}

    def snapshot(self):
        with self.lock:
            self.refresh()
            value = {k: json.loads(json.dumps(self.state.get(k))) for k in ('revision', 'data', 'assets')}
            value['paths'] = self.visible_paths()
            data = value['data']
            if data and self.unavailable:
                # A project whose file is not readable is left out, so no device can edit a copy
                # of it that would have nowhere to be saved. It comes back when its file does.
                data['properties'] = [p for p in data.get('properties', []) if p.get('id') not in self.unavailable]
                data['projects'] = [p for p in data.get('projects', []) if p.get('propertyId') not in self.unavailable]
            value['unavailable'] = self.unavailable_projects()
            return value

    @staticmethod
    def check_records(data):
        if not isinstance(data, dict) or not all(isinstance(data.get(k), list) for k in ('properties', 'projects', 'materials', 'products')) or not isinstance(data.get('settings'), dict):
            raise WorkspaceError('Invalid workspace')
        for key in ('properties', 'projects', 'materials', 'products'):
            records = data[key]
            if any(not isinstance(p, dict) or not isinstance(p.get('id'), str) or not 0 < len(p['id']) <= 160 for p in records) or len({p['id'] for p in records}) != len(records):
                raise WorkspaceError('Workspace records need unique valid identities')

    def check_assets(self, data, assets):
        if not isinstance(assets, dict) or len(assets) > 100000:
            raise WorkspaceError('Invalid asset manifest')
        pictures = self.picture_assets(data, assets)
        assets = {**assets, **pictures}
        for identifier, asset in assets.items():
            if not isinstance(identifier, str) or not 0 < len(identifier) <= 160 or not isinstance(asset, dict) or not HASH.fullmatch(str(asset.get('hash', ''))):
                raise WorkspaceError('Invalid asset reference')
            path = self.root / 'blobs' / asset['hash']
            if not path.is_file() or asset.get('size') != path.stat().st_size:
                raise WorkspaceError('Upload every referenced asset before saving')
        return pictures, assets

    @staticmethod
    def resend(message):
        error = WorkspaceError(message + '; sending them again', 409)
        error.code = 'resend-projects'
        return error

    def commit(self, request):
        return self.commit_once(request)[0]

    def committed(self, save_id):
        """The revision the save with this id made, or None if the Mac never committed it."""
        with self.lock: found = (self.state.get('saves') or {}).get(save_id)
        return found.get('revision') if isinstance(found, dict) else found

    @staticmethod
    def save_fingerprint(request):
        """What a save carries, reduced to one fingerprint: the same id must come with the same save."""
        body = {k: request.get(k) for k in ('data', 'projectData', 'assets', 'unchangedProjects', 'propertyOrder')}
        return hashlib.sha256(json.dumps(body, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()

    def commit_once(self, request):
        """Commit a save; returns (revision, repeated). A save carrying an id the Mac has already
        committed is not committed again: the answer is the revision that commit made."""
        if not isinstance(request, dict) or type(request.get('revision')) is not int:
            raise WorkspaceError('A base revision is required')
        save_id = request.get('saveId')
        if save_id is not None and (not isinstance(save_id, str) or not 0 < len(save_id) <= 200):
            raise WorkspaceError('A save id is text of 1 to 200 characters')
        fingerprint = self.save_fingerprint(request) if save_id is not None else None
        with self.lock:
            found = (self.state.get('saves') or {}).get(save_id) if save_id is not None else None
            if found is not None:
                if isinstance(found, dict) and found.get('body') != fingerprint:
                    error = WorkspaceError('This save id was already used for a different save; give each save a new random id', 409)
                    error.code = 'save-id-reused'
                    raise error
                return (found.get('revision') if isinstance(found, dict) else found), True
            return self.commit_new(request, save_id, fingerprint), False

    def commit_new(self, request, save_id, fingerprint=None):
        data, assets = request.get('data'), request.get('assets')
        self.check_records(data)
        order = request.get('propertyOrder')
        if order is not None and (not isinstance(order, list) or not all(isinstance(i, str) for i in order) or len(set(order)) != len(order) or not {p['id'] for p in data['properties']} <= set(order)):
            raise WorkspaceError('Invalid property order')
        with self.lock:
            self.refresh()
            if request['revision'] != self.state['revision']:
                raise WorkspaceError('Workspace changed on another device', 409)
            if order is not None:
                # Properties the client did not change since this revision are named, not
                # sent: the revision check above makes the held record exactly the client's.
                held = {p['id']: p for p in (self.state.get('data') or {}).get('properties', [])}
                sent = {p['id']: p for p in data['properties']}
                if any(i not in sent and i not in held for i in order): raise self.resend('Projects changed on disk')
                data = {**data, 'properties': [sent.get(i) or held[i] for i in order]}
                self.check_records(data)
            pictures, assets = self.check_assets(data, assets)
            # A tab running an older Tiksi would read picture references as broken images
            # and save them blank. It must reload before it can write.
            if (pictures or self.has_pictures) and request.get('pictureFiles') is not True:
                raise WorkspaceError('This Tiksi tab is out of date; reload it to keep saving', 426)
            value = {'revision': self.state['revision'] + 1, 'data': data, 'assets': assets}
            # Which saves were committed is the Mac's own record, kept with its catalog and
            # never in a project file; it is written in the same step as the save itself.
            saves = dict(self.state.get('saves') or {})
            if save_id is not None:
                saves[save_id] = {'revision': value['revision'], 'body': fingerprint}
                for old in list(saves)[:max(0, len(saves) - KEEP_SAVE_IDS)]: del saves[old]
            value['saves'] = saves
            encoded = json.dumps(value, ensure_ascii=False).encode('utf-8')
            if len(encoded) > MAX_JSON: raise WorkspaceError('Workspace metadata exceeds 32 MB', 413)
            if self.path.exists():
                # Keep every committed revision for recovery; assets are never garbage-collected here.
                history = self.root / 'history' / (str(self.state['revision']) + '.json')
                self.keep_history(history)
            slices = request.get('projectData')
            # A project file the client did not change since the revision it saved against
            # is named instead of sent; the server already holds exactly that file.
            unchanged = request.get('unchangedProjects', [])
            if not isinstance(slices, dict) or not isinstance(unchanged, list) or not all(isinstance(i, str) for i in unchanged) or set(slices) & set(unchanged) or len(set(unchanged)) != len(unchanged) or set(slices) | set(unchanged) != {p.get('id') for p in data['properties']}:
                raise WorkspaceError('Every project must have a complete project file')
            by_id = {p['id']: p for p in data['properties']}
            for identifier in unchanged:
                held = self.parts.get(identifier)
                if not isinstance(held, dict) or held.get('properties') != [by_id[identifier]]:
                    raise self.resend('Project files changed on disk')
            slices = {**{i: self.parts[i] for i in unchanged}, **slices}
            migration = request.get('migration')
            if migration:
                self.archive_copy(migration, 'browser-migration')
            staged = []
            destinations = {}
            try:
                for prop in data['properties']:
                    identifier = prop['id']
                    part = slices[identifier]
                    if not isinstance(part, dict) or part.get('properties') != [prop]: raise WorkspaceError('Project file does not match workspace')
                    if identifier in self.unavailable:
                        # Its file is missing or unreadable: nothing is written at that path. A
                        # device that still had the project and changed it gets its copy kept
                        # in the server's recovery copies; the rest of the save goes ahead.
                        destinations[identifier] = self.paths[identifier]
                        relevant = {i: assets[i] for i in self.referenced(part) if i in assets}
                        if self.parts.get(identifier) != part or self.part_assets.get(identifier) != relevant:
                            self.archive_copy({'data': part, 'assets': relevant}, 'unavailable-project')
                        continue
                    base = project_file_base(prop.get('name', 'Project'))
                    folder = self.projects_dir / (base + '-' + hashlib.sha256(identifier.encode()).hexdigest()[:8])
                    dest = Path(self.paths.get(identifier) or self.state.get('archived', {}).get(identifier) or self.planned.get(identifier) or str(folder / (base + '.tiksi')))
                    destinations[identifier] = str(dest)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    files = self.referenced(part)
                    relevant = {i: assets[i] for i in files if i in assets}
                    if self.parts.get(identifier) == part and self.part_assets.get(identifier) == relevant: continue
                    # The bundle itself contains every available original. The blob directory
                    # is a rebuildable transport cache, never the only copy of a saved asset.
                    with tempfile.NamedTemporaryFile(dir=dest.parent, suffix='.tmp', delete=False) as out:
                        temp = Path(out.name)
                    staged.append((temp, dest, identifier))
                    # Only the records changed: the new file is the old one with new records, its
                    # originals left where they are. Otherwise the whole file is written afresh.
                    same_originals = {i: a.get('hash') for i, a in (self.part_assets.get(identifier) or {}).items()} == {i: a.get('hash') for i, a in relevant.items()}
                    if not (same_originals and self.rewrite_records(dest, temp, part, relevant)): self.bundle(temp, part, relevant)
                    # History stores metadata revisions against immutable original blobs,
                    # avoiding a full copy of a large scan on every note/geometry edit.
                # All files are complete before replacing any canonical file. A durable
                # journal lets startup finish a multi-project commit after interruption.
                # A project left out while its file is unavailable keeps its registered path.
                value['paths'] = {**{i: name for i, (name, _) in self.unavailable.items()}, **destinations}
                value['archived'] = {**self.state.get('archived', {}), **{i: name for i, name in self.paths.items() if i not in slices and i not in self.unavailable}}
                for i in slices: value['archived'].pop(i, None)
                journal = self.root / 'pending.json'
                # The note is written in full to a spare file and then renamed, so a crash or a
                # full disk leaves either the whole note or none.
                note = self.root / 'pending.tmp'
                try:
                    with note.open('w', encoding='utf-8') as out:
                        json.dump({'state': value, 'files': [[str(a), str(b)] for a, b, _ in staged]}, out)
                        out.flush(); os.fsync(out.fileno())
                    os.replace(note, journal)
                finally:
                    if note.exists(): note.unlink()
                for temp, dest, identifier in staged:
                    os.replace(temp, dest)
                    self.stamps[str(dest)] = self.known[str(dest)] = (dest.stat().st_mtime_ns, dest.stat().st_size)
                self.state, self.paths = value, value['paths']
                for i in destinations: self.planned.pop(i, None)
                self.has_pictures = bool(pictures)
                held_parts, held_assets = self.parts, self.part_assets
                self.parts = {i: (held_parts[i] if i in self.unavailable and i in held_parts else part) for i, part in slices.items()}
                self.part_assets = {i: (held_assets.get(i, {}) if i in self.unavailable and i in held_parts else {k: assets[k] for k in self.referenced(part) if k in assets}) for i, part in slices.items()}
                saved = value['revision']
                if any(i in self.unavailable for i in slices):
                    # One more revision, so the device that sent an unavailable project reads
                    # the workspace again and sees that project left out, with its message.
                    self.state = {**value, 'revision': saved + 1}
                self.persist_catalog()
                journal.unlink()
            finally:
                for temp, _, _ in staged:
                    if temp.exists() and not (self.root / 'pending.json').exists(): temp.unlink()
            return saved

    def keep_history(self, history):
        """Copy the catalog into history, whole or not at all. A copy left half written by an
        earlier failure is set aside (never deleted) and written again."""
        if history.exists():
            try:
                json.loads(history.read_text(encoding='utf-8'))
                return
            except (ValueError, UnicodeDecodeError):
                os.replace(history, history.with_name(history.stem + '.unreadable-' + str(time.time_ns()) + '.json'))
        write_whole(history, self.path.read_bytes())

    def archive_copy(self, record, label='conflict'):
        """Preserve a declined/uncommitted variant without changing canonical data."""
        with self.lock:
            if not isinstance(record, dict) or not isinstance(record.get('data'), dict) or not isinstance(record.get('assets'), dict): raise WorkspaceError('Invalid recovery copy')
            if len(json.dumps(record['data'], ensure_ascii=False).encode()) > MAX_JSON: raise WorkspaceError('Recovery metadata exceeds 32 MB', 413)
            record = {**record, 'assets': {**record['assets'], **self.picture_assets(record['data'], record['assets'])}}
            for asset in record['assets'].values():
                if not isinstance(asset, dict) or not HASH.fullmatch(str(asset.get('hash', ''))): raise WorkspaceError('Invalid recovery asset')
                path = self.root / 'blobs' / asset['hash']
                if not path.is_file() or path.stat().st_size != asset.get('size'): raise WorkspaceError('Incomplete recovery asset')
            tag = hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()
            destination = self.root / 'history' / (label + '-' + tag + '.tiksi')
            if not destination.exists():
                with tempfile.NamedTemporaryFile(dir=destination.parent, suffix='.tmp', delete=False) as out: temp = Path(out.name)
                try:
                    self.bundle(temp, record['data'], record['assets'], 'tiksi-bundle')
                    os.replace(temp, destination)
                finally:
                    if temp.exists(): temp.unlink()
            return destination.name

    @staticmethod
    def entries(assets):
        return [{**asset, 'id': i, 'path': 'files/' + hashlib.sha256(i.encode()).hexdigest() + '.bin'} for i, asset in assets.items()]

    def bundle(self, destination, data, assets, format='tiksi-project'):
        # The originals come first and the two small records last, so a later save that changes
        # only the records can rewrite just the end of the file (rewrite_records).
        entries = self.entries(assets)
        with zipfile.ZipFile(destination, 'w', zipfile.ZIP_STORED) as archive:
            for entry in entries: archive.write(self.root / 'blobs' / entry['hash'], entry['path'])
            archive.writestr('manifest.json', json.dumps({'format': format, 'version': 1, 'app': 'tiksi', 'files': entries}))
            archive.writestr('workspace.json', json.dumps(data, ensure_ascii=False))
        with Path(destination).open('rb') as saved: os.fsync(saved.fileno())

    def rewrite_records(self, source, temp, data, assets, format='tiksi-project'):
        """Make temp a copy of the project file source with new records (workspace.json and
        manifest.json) and the same originals, writing only the end of the file. It applies when
        source is exactly as this server last wrote or read it, holds exactly these originals,
        and has its records after them. Returns False, with temp untouched, when it does not; the
        caller then writes the whole file. temp is renamed into place by the caller, so the
        project file is replaced whole or not at all either way."""
        source, temp = Path(source), Path(temp)
        try:
            found = source.stat()
            if self.stamps.get(str(source)) != (found.st_mtime_ns, found.st_size): return False
            with zipfile.ZipFile(source) as old: infos = old.infolist()
        except (OSError, zipfile.BadZipFile): return False
        entries = self.entries(assets)
        tail = [i for i in infos if i.filename in RECORDS]
        body = [i for i in infos if i.filename not in RECORDS]
        if len(tail) != 2 or sorted(i.filename for i in body) != sorted(e['path'] for e in entries): return False
        start = min(i.header_offset for i in tail)
        if any(i.header_offset > start for i in body): return False
        try:
            temp.unlink(missing_ok=True)
            clone(source, temp)
            with temp.open('r+b') as handle:
                with zipfile.ZipFile(handle, 'a') as archive:
                    # Forget the old records and write the new ones where they began; closing
                    # writes the list of members after them and cuts the file there.
                    archive.filelist = [i for i in archive.filelist if i.filename not in RECORDS]
                    for name in RECORDS: archive.NameToInfo.pop(name, None)
                    archive.start_dir = start
                    archive.writestr('manifest.json', json.dumps({'format': format, 'version': 1, 'app': 'tiksi', 'files': entries}))
                    archive.writestr('workspace.json', json.dumps(data, ensure_ascii=False))
                handle.flush(); os.fsync(handle.fileno())
            # The originals must be exactly where they were, and the records read back as written.
            with zipfile.ZipFile(temp) as new:
                kept = {i.filename: (i.header_offset, i.CRC, i.compress_size) for i in new.infolist() if i.filename not in RECORDS}
                if kept != {i.filename: (i.header_offset, i.CRC, i.compress_size) for i in body} or json.loads(new.read('workspace.json')) != data: raise ValueError('records rewrite did not read back')
            return True
        except (OSError, ValueError, zipfile.BadZipFile, AttributeError, KeyError):
            log.warning('Wrote %s in full: its records could not be rewritten on their own.', source.name, exc_info=True)
            with temp.open('wb'): pass
            return False

    @staticmethod
    def referenced(data):
        ids = set()
        for prop in data.get('properties', []):
            for scan in prop.get('scans', []):
                ids.add(scan['id'])
                if scan.get('originalFileId'): ids.add(scan['originalFileId'])
            ids.update(p['id'] for p in prop.get('photos', []))
            # Walk-through videos and the frames saved with tape readings are originals too.
            ids.update(v['id'] for v in prop.get('videos', []) if isinstance(v, dict) and isinstance(v.get('id'), str))
            ids.update(m['frameAssetId'] for m in prop.get('measurements', []) if isinstance(m, dict) and isinstance(m.get('frameAssetId'), str))
        # Pictures anywhere in the project's records (thumbnails, plan underlays, product images).
        ids.update(picture_refs(data))
        return ids

    def forget(self, identifier):
        """Take a project whose file is gone for good off the Mac's list. Only a project whose file
        is missing can be taken off, and no file anywhere is deleted, moved or written: the
        project's record stays in the server's saved catalog copies, and a clean-up always keeps
        the newest copy that holds it (cleanup_plan). If its file turns up in the projects folder
        later, it is found again like any other project file."""
        with self.lock:
            self.refresh()
            if identifier not in self.unavailable:
                raise WorkspaceError('Only a project whose file is missing can be taken off the list', 409)
            if self.unavailable[identifier][1] != 'missing':
                # The file is there but cannot be read (permissions, a failing drive, damage): it
                # may come back, so the project stays listed.
                raise WorkspaceError('This project file is there but cannot be read; fix that rather than taking it off the list', 409)
            if self.path.exists(): self.keep_history(self.root / 'history' / (str(self.state['revision']) + '.json'))
            path, _ = self.unavailable.pop(identifier)
            self.paths.pop(identifier, None)
            for table in (self.parts, self.part_assets): table.pop(identifier, None)
            for table in (self.stamps, self.known, self.unreadable): table.pop(path, None)
            data = self.state.get('data')
            if data:
                data['properties'] = [p for p in data.get('properties', []) if p.get('id') != identifier]
                data['projects'] = [p for p in data.get('projects', []) if p.get('propertyId') != identifier]
            self.state['revision'] += 1
            self.persist_catalog()
            log.info('Took a project off the list at the owner\'s request; its file was at %s and nothing was deleted.', path)
            return self.state['revision']

    def check_available(self, identifier):
        with self.lock:
            self.refresh()
            if identifier in self.unavailable:
                found = next(p for p in self.unavailable_projects() if p['id'] == identifier)
                error = WorkspaceError(found['message'], 409)
                error.code = 'project-unavailable'
                raise error

    # One definition of a trusted caller, shared with the server's own check (tools/serve.py).
    trusted_peer = staticmethod(trusted_peer)

    def dispatch(self, h):
        path = urlsplit(h.path).path
        if path != '/api/workspace' and not path.startswith('/api/workspace/'): return False
        with self.lock: self.jobs += 1
        try:
            if not self.trusted_peer(h.client_address[0]): raise WorkspaceError('Workspace access requires this Mac or Tailscale', 403)
            origin = h.headers.get('Origin')
            if origin and urlsplit(origin).netloc != h.headers.get('Host'): raise WorkspaceError('Use the Tiksi app on this server', 403)
            # Even reads require a non-simple header. Cross-origin websites cannot read or
            # seed private state, including when fetch metadata is absent on HTTP origins.
            if h.headers.get('X-Tiksi-Workspace') != '1': raise WorkspaceError('Use the Tiksi workspace client', 403)
            if path == '/api/workspace/capabilities' and h.command == 'GET':
                features = list(FEATURES) + (['restart'] if self.restart else [])
                self.reply(h, 200, {'instanceId': self.identity, 'token': self.token, 'storage': 'project-files', 'projectsFolder': str(self.projects_dir), 'features': features})
                return True
            if not secrets.compare_digest(h.headers.get('X-Tiksi-Token', ''), self.token): raise WorkspaceError('Reconnect to the workspace server', 403)
            if path == '/api/workspace/head' and h.command == 'GET':
                with self.lock:
                    self.refresh()
                    revision = self.state['revision']
                asked = parse_qs(urlsplit(h.path).query).get('saveId', [None])[0]
                # What code the Mac now serves: an open page from older code reloads when idle.
                code = {'codeVersion': self.code_version.value()} if self.code_version else {}
                self.reply(h, 200, {'revision': revision, **code, **({'save': self.save_answer(asked)} if asked is not None else {})})
            elif path == '/api/workspace/saves' and h.command == 'GET':
                # Did the Mac commit the save with this id? ?id=<save id>
                asked = parse_qs(urlsplit(h.path).query).get('id', [None])[0]
                if not asked or len(asked) > 200: raise WorkspaceError('Ask with ?id=<save id>')
                self.reply(h, 200, self.save_answer(asked))
            elif path == '/api/workspace' and h.command == 'GET':
                self.reply(h, 200, self.snapshot())
            elif path == '/api/workspace' and h.command == 'PUT':
                payload = self.read(h, MAX_WORKSPACE_REQUEST)
                try: request = json.loads(payload)
                except (ValueError, UnicodeDecodeError): raise WorkspaceError('Workspace must be JSON')
                revision, repeated = self.commit_once(request)
                with self.lock: paths, unavailable = self.visible_paths(), self.unavailable_projects()
                saved = {'saveId': request['saveId'], 'repeated': repeated} if isinstance(request, dict) and request.get('saveId') is not None else {}
                self.reply(h, 200, {'revision': revision, 'paths': paths, 'unavailable': unavailable, **saved})
            elif path == '/api/workspace/restart' and h.command == 'POST':
                # The server starts again with the code now in its folder. Long jobs (photo to 3D,
                # model conversion, ...) would stop: refused with code 'busy' unless ?force=1.
                if not self.restart: raise WorkspaceError('This server cannot restart itself', 404)
                force = parse_qs(urlsplit(h.path).query).get('force', [''])[0] == '1'
                self.reply(h, 202, self.restart(force))
            elif path == '/api/workspace/recovery' and h.command == 'GET':
                files = sorted((self.root / 'history').glob('*.tiksi'), key=lambda p: p.stat().st_mtime, reverse=True)
                self.reply(h, 200, {'copies': [{'name': p.name, 'size': p.stat().st_size, 'modified': p.stat().st_mtime} for p in files]})
            elif path.startswith('/api/workspace/recovery/') and h.command == 'GET':
                name = path.removeprefix('/api/workspace/recovery/')
                if not re.fullmatch(r'[a-z0-9-]+\.tiksi', name): raise WorkspaceError('Invalid recovery name', 400)
                target = self.root / 'history' / name
                if not target.is_file(): raise WorkspaceError('Recovery copy not found', 404)
                if parse_qs(urlsplit(h.path).query).get('summary') == ['1']:
                    with zipfile.ZipFile(target) as archive:
                        info = archive.getinfo('workspace.json')
                        if info.file_size > MAX_JSON: raise WorkspaceError('Recovery metadata is too large', 413)
                        data = json.loads(archive.read(info))
                    self.reply(h, 200, {'properties': [{'id': p.get('id'), 'name': p.get('name'), 'walls': len(p.get('walls', [])), 'rooms': len(p.get('rooms', []))} for p in data.get('properties', [])], 'products': len(data.get('products', [])), 'scopes': len(data.get('projects', []))})
                else:
                    from server.folder_intake import FolderIntakeService
                    FolderIntakeService.send_file(h, target)
            elif path == '/api/workspace/recovery' and h.command == 'POST':
                payload = self.read(h, MAX_WORKSPACE_REQUEST)
                try: record = json.loads(payload)
                except (ValueError, UnicodeDecodeError): raise WorkspaceError('Recovery copy must be JSON')
                self.reply(h, 200, {'recovery': self.archive_copy(record)})
            elif path == '/api/workspace/blobs' and h.command == 'POST':
                length = self.length(h, MAX_BLOB)
                class Upload:
                    remaining = length
                    def read(self, amount):
                        if not self.remaining: return b''
                        data = h.rfile.read(min(amount, self.remaining))
                        if not data: raise WorkspaceError('Upload was truncated')
                        self.remaining -= len(data)
                        return data
                digest, size = self.store_blob(Upload())
                self.reply(h, 200, {'hash': digest, 'size': size})
            elif path.startswith('/api/workspace/mirror/'):
                from server.sketchup_open import at_this_mac
                identifier = path.removeprefix('/api/workspace/mirror/')
                action = identifier.rsplit('/', 1)[-1]
                if action in ('state', 'open', 'info'): identifier = identifier.rsplit('/', 1)[0]
                if identifier not in self.paths: raise WorkspaceError('Project not found', 404)
                self.check_available(identifier)
                source = Path(self.paths[identifier])
                model = source.with_suffix('.skp')
                state_path = source.parent / ('.' + source.stem + '.mirror.json')
                if action == 'info' and h.command == 'GET':
                    self.reply(h, 200, {'file': source.name, 'exists': model.exists(), 'size': model.stat().st_size if model.exists() else 0, 'mtime': str(model.stat().st_mtime_ns) if model.exists() else '0'})
                elif action == 'state':
                    if h.command == 'PUT':
                        value = json.loads(self.read(h, MAX_JSON))
                        write_whole(state_path, json.dumps(value).encode('utf-8'))
                    value = json.loads(state_path.read_text(encoding='utf-8')) if state_path.exists() else {'file': source.name}
                    self.reply(h, 200, value)
                elif action == 'open' and h.command == 'POST':
                    if not at_this_mac(h.client_address[0], h.headers.get('Host')): raise WorkspaceError('Open SketchUp on the Mac; the model remains viewable here', 403)
                    if not model.exists(): raise WorkspaceError('The SketchUp mirror has not been created yet', 404)
                    service = getattr(h.server, 'model_conversion', None)
                    if service is None: raise WorkspaceError('SketchUp service unavailable', 422)
                    from server.sketchup_open import OpenError
                    try: opened = service.open_sketchup({'name': model.name, 'size': model.stat().st_size, 'mtime': model.stat().st_mtime * 1000, 'folder': model.parent.name, 'hint': str(model)})
                    except OpenError as error: raise WorkspaceError(str(error), error.status)
                    self.reply(h, 200, {'file': model.name, **opened})
                elif h.command == 'GET':
                    if not model.exists(): raise WorkspaceError('Mirror not found', 404)
                    h.send_response(200); h.send_header('Content-Type', 'application/octet-stream'); h.send_header('Content-Length', str(model.stat().st_size)); h.send_header('X-File-Mtime', str(model.stat().st_mtime_ns)); h.send_header('Cache-Control', 'no-store'); h.end_headers()
                    with model.open('rb') as source:
                        while chunk := source.read(1024 * 1024): h.wfile.write(chunk)
                elif h.command == 'PUT':
                    stamp = lambda: str(model.stat().st_mtime_ns) if model.exists() else '0'
                    if h.headers.get('X-File-Mtime') != stamp(): raise WorkspaceError('SketchUp model changed; retry before overwriting', 409)
                    # The model is received into a spare file of its own beside it, never held
                    # whole in memory, and renamed into place only if nobody changed it meanwhile.
                    temp = self.receive(h, MAX_BLOB, model)
                    try:
                        with self.lock:
                            if h.headers.get('X-File-Mtime') != stamp(): raise WorkspaceError('SketchUp model changed; retry before overwriting', 409)
                            if model.exists():
                                shutil.copy2(model, model.with_name(model.stem + '.before-sync-' + str(time.time_ns()) + '.skp'))
                            os.replace(temp, model)
                            try: prune_before_sync(model)
                            except OSError as error: logging.warning('Old SketchUp copies were not cleared: %s', error)   # the model itself is saved
                    finally: temp.unlink(missing_ok=True)
                    self.reply(h, 200, {})
                else: raise WorkspaceError('Mirror endpoint not found', 404)
            elif path.startswith('/api/workspace/document/') and h.command == 'GET':
                import mimetypes
                identifier = path.removeprefix('/api/workspace/document/')
                if identifier not in self.paths: raise WorkspaceError('Project is not mounted', 404)
                self.check_available(identifier)
                relative = parse_qs(urlsplit(h.path).query).get('path', [''])[0]
                target, _ = open_in_folder(self.project_folder(identifier), relative, run=lambda *a, **k: subprocess.CompletedProcess(a, 0))
                if not target.is_file() or target.suffix.lower() not in DOCUMENT_TYPES or not opens_directly(target):
                    raise WorkspaceError('This file is not a supported project document', 400)
                mime = mimetypes.guess_type(target.name)[0] or 'application/octet-stream'
                size = target.stat().st_size
                h.send_response(200); h.send_header('Content-Type', mime); h.send_header('Content-Length', str(size))
                h.send_header('Cache-Control', 'no-store'); h.send_header('X-Content-Type-Options', 'nosniff')
                h.end_headers()
                with target.open('rb') as source:
                    remaining = size
                    while remaining:
                        chunk = source.read(min(1024 * 1024, remaining))
                        if not chunk: h.close_connection = True; break
                        h.wfile.write(chunk); remaining -= len(chunk)
            elif path.startswith('/api/workspace/open/') and h.command == 'POST':
                # Product documents and the project folder, opened in Finder or Preview on this Mac.
                from server.sketchup_open import at_this_mac
                identifier = path.removeprefix('/api/workspace/open/')
                if identifier not in self.paths: raise WorkspaceError('This property has no project folder yet; save it to disk first', 404)
                self.check_available(identifier)
                if not at_this_mac(h.client_address[0], h.headers.get('Host')): raise WorkspaceError('Project files open on the Mac running Tiksi; use Tiksi at localhost on that Mac', 422)
                try: request = json.loads(self.read(h, 64 * 1024))
                except (ValueError, UnicodeDecodeError): raise WorkspaceError('Open request must be JSON')
                if not isinstance(request, dict): raise WorkspaceError('Open request must be an object')
                target, action = open_in_folder(self.project_folder(identifier), request.get('path', ''), self.run)
                # action is 'opened', or 'shown' when the file is not a document and was only shown in Finder.
                self.reply(h, 200, {'path': str(target.relative_to(self.project_folder(identifier).resolve())), 'folder': self.project_folder(identifier).name, 'action': action})
            elif path.startswith('/api/workspace/photos/'):
                # The project's photos, read where they are in its folder (server/project_photos.py).
                self.project_photos(h, path.removeprefix('/api/workspace/photos/'))
            elif path.startswith('/api/workspace/uploads/'):
                # An original sent in pieces (see upload_piece); a stalled upload continues where it stopped.
                digest = path.removeprefix('/api/workspace/uploads/')
                if not HASH.fullmatch(digest): raise WorkspaceError('Invalid hash', 404)
                if h.command == 'GET':
                    received, size, done = self.upload_status(digest)
                    self.reply(h, 200, {'hash': digest, 'size': size, 'received': received, 'done': done})
                elif h.command == 'PUT':
                    # An empty piece is allowed: it finishes an upload whose part is already whole.
                    length = self.length(h, MAX_PIECE, empty=True)
                    piece = Piece(h.rfile, length)
                    try:
                        try: size, offset = int(h.headers.get('X-Upload-Size', '')), int(h.headers.get('X-Upload-Offset', ''))
                        except ValueError: raise WorkspaceError('Send X-Upload-Size and X-Upload-Offset')
                        received, size, done = self.upload_piece(digest, size, offset, piece, length)
                    finally:
                        # A refused piece is read to its end before the answer goes, so the
                        # browser, still sending, receives the answer instead of a cut connection.
                        piece.discard_rest()
                    self.reply(h, 200, {'hash': digest, 'size': size, 'received': received, 'done': done})
                else: raise WorkspaceError('Upload endpoint not found', 404)
            elif path.startswith('/api/workspace/unavailable/') and path.endswith('/forget') and h.command == 'POST':
                identifier = unquote(path.removeprefix('/api/workspace/unavailable/').removesuffix('/forget'))
                revision = self.forget(identifier)
                with self.lock: self.reply(h, 200, {'revision': revision, 'unavailable': self.unavailable_projects()})
            elif path == '/api/workspace/cleanup' and h.command == 'GET':
                # What a clean-up would remove (counts, bytes, and the list); nothing is removed.
                self.reply(h, 200, self.cleanup_plan())
            elif path == '/api/workspace/cleanup' and h.command == 'POST':
                # Removes exactly the list sent back, if it is still what would be removed.
                try: asked = json.loads(self.read(h, 16 * 1024 * 1024))
                except (ValueError, UnicodeDecodeError): raise WorkspaceError('Send back the list to remove as JSON')
                self.reply(h, 200, self.cleanup(asked))
            elif path == '/api/workspace/blobs/held' and h.command == 'POST':
                # Which of these stored originals the Mac already holds, in one question.
                try: asked = json.loads(self.read(h, 2 * 1024 * 1024)).get('hashes')
                except (ValueError, UnicodeDecodeError, AttributeError): raise WorkspaceError('Send {"hashes": [...]}')
                if not isinstance(asked, list) or len(asked) > 10000 or not all(isinstance(d, str) for d in asked): raise WorkspaceError('Send at most 10000 hashes')
                held = [d for d in dict.fromkeys(asked) if HASH.fullmatch(d) and self.held(d)]
                self.reply(h, 200, {'held': held, 'sizes': {d: (self.root / 'blobs' / d).stat().st_size for d in held}})
            elif path.startswith('/api/workspace/blobs/') and h.command in ('GET', 'HEAD'):
                digest = path.removeprefix('/api/workspace/blobs/')
                if not HASH.fullmatch(digest): raise WorkspaceError('Asset not found', 404)
                dest = self.root / 'blobs' / digest
                if not self.held(digest): raise WorkspaceError('Asset not found', 404)
                # A blob is named by its content and never changes: this browser may keep it.
                tag = '"' + digest + '"'
                asked = parse_qs(urlsplit(h.path).query).get('size', [None])[0]
                if asked is not None:
                    # ?size=<longest side>: a smaller copy of a picture for a phone, made on the Mac.
                    if asked not in [str(n) for n in PREVIEW_SIZES]: raise WorkspaceError('Ask for size ' + ', '.join(map(str, PREVIEW_SIZES)))
                    tag = '"' + digest + '-' + asked + '"'
                    if tag in [t.strip() for t in h.headers.get('If-None-Match', '').split(',')]:
                        h.send_response(304); h.send_header('ETag', tag); h.send_header('Cache-Control', 'private, max-age=31536000, immutable'); h.end_headers()
                        return True
                    copy = self.preview(digest, int(asked))
                    h.send_response(200)
                    h.send_header('Content-Type', 'image/jpeg' if copy != dest else 'application/octet-stream')
                    h.send_header('Content-Length', str(copy.stat().st_size))
                    h.send_header('ETag', tag)
                    h.send_header('X-Tiksi-Preview', 'smaller' if copy != dest else 'original')
                    h.send_header('Cache-Control', 'private, max-age=31536000, immutable')
                    h.end_headers()
                    if h.command == 'GET':
                        with copy.open('rb') as source: shutil.copyfileobj(source, h.wfile, 1024 * 1024)
                    return True
                if tag in [t.strip() for t in h.headers.get('If-None-Match', '').split(',')]:
                    h.send_response(304)
                    h.send_header('ETag', tag)
                    h.send_header('Cache-Control', 'private, max-age=31536000, immutable')
                    h.end_headers()
                    return True
                size = dest.stat().st_size
                # One byte range when asked for: a walk-through video plays and seeks on the phone.
                wanted = byte_range(h.headers.get('Range') if h.headers.get('If-Range', tag) == tag else None, size)
                if wanted == 'unsatisfiable':
                    h.send_response(416); h.send_header('Content-Range', 'bytes */%d' % size); h.send_header('Content-Length', '0'); h.end_headers()
                    return True
                start, end = wanted or (0, size - 1)
                h.send_response(206 if wanted else 200)
                if wanted: h.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
                h.send_header('Content-Type', 'application/octet-stream')
                h.send_header('Content-Length', str(end - start + 1))
                h.send_header('Accept-Ranges', 'bytes')
                h.send_header('ETag', tag)
                h.send_header('Cache-Control', 'private, max-age=31536000, immutable')
                h.end_headers()
                if h.command == 'HEAD': return True
                with dest.open('rb') as source:
                    source.seek(start); part = Part(source, end - start + 1)
                    while chunk := part.read(1024 * 1024): h.wfile.write(chunk)
            else: raise WorkspaceError('Workspace endpoint not found', 404)
        except WorkspaceError as error:
            h.close_connection = True
            self.reply(h, error.status, {'error': str(error), **({'code': error.code} if getattr(error, 'code', None) else {}),
                                         **({'received': error.received} if hasattr(error, 'received') else {}),
                                         **({'plan': error.plan} if hasattr(error, 'plan') else {})})
        except (OSError, ValueError, TypeError, KeyError):
            # The page gets a plain sentence; the server log gets the real error and where it happened.
            log.exception('Project files could not be updated (%s %s)', h.command, path)
            h.close_connection = True
            self.reply(h, 500, {'error': 'Project files could not be updated. Existing copies and recovery data have been preserved.'})
        finally:
            with self.lock: self.jobs -= 1
        return True

    def project_photos(self, h, rest):
        from server import project_photos as photos
        identifier, _, action = rest.partition('/')
        identifier = unquote(identifier)
        query = parse_qs(urlsplit(h.path).query)
        asked = lambda name: query.get(name, [''])[0]
        with self.lock:
            if identifier not in self.paths: raise WorkspaceError('This property has no project folder yet; save it to disk first', 404)
            self.check_available(identifier)
            folder = self.project_folder(identifier)
        if action == '' and h.command == 'GET':
            self.reply(h, 200, {'folder': folder.name, **photos.list_photos(folder)})
        elif action in ('file', 'preview') and h.command in ('GET', 'HEAD'):
            source = photos.resolve(folder, asked('path'))
            tag = photos.tag_of(source)
            longest = asked('size')
            if action == 'preview':
                try: longest = int(longest)
                except ValueError: raise WorkspaceError('Ask for size ' + ', '.join(map(str, PREVIEW_SIZES)))
                tag = tag[:-1] + '-' + str(longest) + '"'
            if tag in [t.strip() for t in h.headers.get('If-None-Match', '').split(',')]:
                h.send_response(304); h.send_header('ETag', tag); h.send_header('Cache-Control', 'private, no-cache'); h.end_headers()
                return
            if action == 'preview':
                copy = photos.preview(self.root / 'folder-previews', source, longest, self.run)
                mime = 'image/jpeg' if copy != source else photos.PICTURES[photos.extension(source.name)]
            else: copy, mime = source, photos.PICTURES[photos.extension(source.name)]
            size = copy.stat().st_size
            wanted = byte_range(h.headers.get('Range') if h.headers.get('If-Range', tag) == tag else None, size) if action == 'file' else None
            if wanted == 'unsatisfiable':
                h.send_response(416); h.send_header('Content-Range', 'bytes */%d' % size); h.send_header('Content-Length', '0'); h.end_headers()
                return
            start, end = wanted or (0, size - 1)
            h.send_response(206 if wanted else 200)
            if wanted: h.send_header('Content-Range', 'bytes %d-%d/%d' % (start, end, size))
            h.send_header('Content-Type', mime)
            h.send_header('Content-Length', str(end - start + 1))
            h.send_header('Accept-Ranges', 'bytes')
            h.send_header('ETag', tag)
            # The browser keeps it and asks again with its tag: a file edited in the folder is sent again.
            h.send_header('Cache-Control', 'private, no-cache')
            h.end_headers()
            if h.command == 'HEAD': return
            with copy.open('rb') as stream:
                stream.seek(start); part = Part(stream, end - start + 1)
                while chunk := part.read(1024 * 1024): h.wfile.write(chunk)
        elif action == 'info' and h.command == 'GET':
            self.reply(h, 200, photos.describe(folder, photos.resolve(folder, asked('path')), self.run))
        elif action == 'hashes' and h.command == 'POST':
            try: paths = json.loads(self.read(h, 256 * 1024)).get('paths')
            except (ValueError, UnicodeDecodeError, AttributeError): raise WorkspaceError('Send {"paths": [...]}')
            self.reply(h, 200, {'hashes': photos.hashes(folder, paths)})
        elif action == 'add' and h.command == 'POST':
            # A photo taken or dropped in Tiksi, written into the project folder's Photos folder.
            length = self.length(h, MAX_BLOB)
            name = photos.clean_name(asked('name'), h.headers.get('Content-Type', ''))
            temp, digest = photos.receive_into(folder, h.rfile.read, length)
            try: relative, written = photos.place(folder, asked('folder') or 'Photos', name, temp, digest)
            finally: temp.unlink(missing_ok=True)
            self.reply(h, 200, {**photos.describe(folder, folder.resolve() / relative, self.run), 'written': written})
        elif action == 'keep' and h.command == 'POST':
            # An original this Mac already stores, copied into the project folder's Photos folder
            # (the page then lets go of it), so it is not sent over again.
            try: request = json.loads(self.read(h, 64 * 1024))
            except (ValueError, UnicodeDecodeError): raise WorkspaceError('Send {"hash": ..., "name": ...}')
            if not isinstance(request, dict) or not HASH.fullmatch(str(request.get('hash', ''))): raise WorkspaceError('Send the stored original\'s hash')
            source = self.root / 'blobs' / request['hash']
            if not source.is_file(): raise WorkspaceError('That original is not stored on this Mac', 404)
            name = photos.clean_name(request.get('name'), str(request.get('mime') or ''))
            temp, digest = photos.copy_into(folder, source)
            try:
                if digest != request['hash']: raise WorkspaceError('The stored original does not match its name; it was not copied', 409)
                relative, written = photos.place(folder, str(request.get('folder') or 'Photos'), name, temp, digest)
            finally: temp.unlink(missing_ok=True)
            self.reply(h, 200, {**photos.describe(folder, folder.resolve() / relative, self.run), 'written': written})
        else: raise WorkspaceError('Photo endpoint not found', 404)

    def save_answer(self, save_id):
        revision = self.committed(save_id)
        return {'saveId': save_id, 'committed': revision is not None, 'revision': revision}

    @staticmethod
    def length(h, limit, empty=False):
        try: length = int(h.headers.get('Content-Length', '0'))
        except ValueError: raise WorkspaceError('Invalid content length')
        if not (0 if empty else 1) <= length <= limit: raise WorkspaceError('Upload exceeds the workspace limit', 413)
        h.connection.settimeout(120)
        return length

    @classmethod
    def receive(cls, h, limit, destination):
        """Copy a request body into a hidden spare file beside destination, in pieces, flushed to
        disk; the caller renames it into place. Nothing is left behind if the upload breaks off."""
        length = cls.length(h, limit)
        destination = Path(destination)
        with tempfile.NamedTemporaryFile(dir=destination.parent, prefix='.' + destination.name + '.', suffix='.tmp', delete=False) as out:
            temp = Path(out.name)
            try:
                left = length
                while left:
                    chunk = h.rfile.read(min(1024 * 1024, left))
                    if not chunk: raise WorkspaceError('Upload was truncated')
                    out.write(chunk); left -= len(chunk)
                out.flush(); os.fsync(out.fileno())
            except BaseException: out.close(); temp.unlink(missing_ok=True); raise
        return temp

    @classmethod
    def read(cls, h, limit):
        length = cls.length(h, limit)
        data = h.rfile.read(length)
        if len(data) != length: raise WorkspaceError('Upload was truncated')
        return data

    @staticmethod
    def reply(h, status, value):
        data = json.dumps(value).encode('utf-8')
        h.send_response(status)
        h.send_header('Content-Type', 'application/json')
        h.send_header('Content-Length', str(len(data)))
        h.send_header('Cache-Control', 'no-store')
        h.end_headers()
        h.wfile.write(data)
