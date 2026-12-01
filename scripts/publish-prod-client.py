#!/usr/bin/env python3
"""Publish a verified static client and preserve the live releases catalog."""
import argparse
import hashlib
import json
import os
import re
import shutil
import tempfile
import urllib.request
from pathlib import Path


def download(url):
    with urllib.request.urlopen(url, timeout=12) as response:
        return response.read()


def atomic_copy(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix='.hoppak-', dir=destination.parent)
    os.close(fd)
    try:
        shutil.copyfile(source, name)
        os.chmod(name, 0o644)
        os.replace(name, destination)
    finally:
        Path(name).unlink(missing_ok=True)


def versions_page_path(root, live_page):
    roots = {name: root / name for name in ('site', 'releases')}
    config = root / 'Caddyfile'
    if config.is_file():
        route = re.search(r'^\s*handle\s+/versions\s*\{(.*?)^\s*\}', config.read_text(), re.M | re.S)
        if route:
            base = re.search(r'^\s*root\s+(?:\*\s+)?/srv/(site|releases)(/[^\s{}]+)?\s*$', route[1], re.M)
            rewrite = re.search(r'^\s*rewrite\s+\*\s+(/[^\s{}]+)\s*$', route[1], re.M)
            if base:
                relative = Path((base[2] or '').lstrip('/'))
                path = roots[base[1]] / relative / (rewrite[1] if rewrite else '/versions').lstrip('/')
                for candidate in (path, path / 'index.html'):
                    if candidate.is_file() and candidate.read_bytes() == live_page:
                        return candidate

    candidates = [path for base in roots.values() for path in base.rglob('*')
                  if (path.suffix == '.html' or path.name == 'versions') and path.is_file()]
    matches = [path for path in candidates
               if path.stat().st_size == len(live_page) and path.read_bytes() == live_page]
    if len(matches) == 1:
        return matches[0]
    names = ', '.join(str(path.relative_to(root)) for path in matches) or 'none'
    raise RuntimeError(f'Could not uniquely match /versions to a production file. Exact matches: {names}')


def verify(origin, version, sha, cover):
    checks = (('/', '/versions.json'), ('/play/', '/play/versions.json'),
              (f'/v/{version}/', f'/v/{version}/versions.json'))
    for page_path, stamp_path in checks:
        page = download(f'{origin}{page_path}?release={sha}').decode()
        if f'<title>Хоппак v{version}</title>' not in page:
            raise RuntimeError(f'Wrong game page at {page_path}')
        stamp = json.loads(download(f'{origin}{stamp_path}?release={sha}'))
        if stamp.get('version') != f'v{version}' or stamp.get('sha') != sha:
            raise RuntimeError(f'Wrong build stamp at {stamp_path}')
        script_tag = re.search(r'hoppak\.js\?v=([a-f0-9]{8})', page)
        if not script_tag:
            raise RuntimeError(f'Cache-busted game script missing at {page_path}')
        script = download(f'{origin}{page_path}hoppak.js?v={script_tag[1]}')
        if hashlib.sha1(script).hexdigest()[:8] != script_tag[1]:
            raise RuntimeError(f'Wrong game script at {page_path}')
    catalog = json.loads(download(f'{origin}/v/versions.json?release={sha}'))
    if [item['version'] for item in catalog if item.get('current')] != [version]:
        raise RuntimeError('Release catalog has the wrong current version')
    page = download(f'{origin}/versions?release={sha}').decode()
    if 'function showRelease(' not in page:
        raise RuntimeError('The updated versions page was not served')
    if not download(f'{origin}{cover}?release={sha}').startswith(b'RIFF'):
        raise RuntimeError('Release cover was not served')
    if not json.loads(download(f'{origin}/api/health')).get('ok'):
        raise RuntimeError('Production API health check failed')


def publish(root, payload, version, sha, origin, replace_current_sha=''):
    if not re.fullmatch(r'[0-9]+\.[0-9]+', version) or not re.fullmatch(r'[0-9a-f]{7,12}', sha):
        raise ValueError('Invalid release version or commit stamp')
    if replace_current_sha and not re.fullmatch(r'[0-9a-f]{7,12}', replace_current_sha):
        raise ValueError('Invalid baseline commit stamp')
    site = root / 'site'
    releases = root / 'releases'
    catalog_path = releases / 'versions.json'
    build = payload / 'game/site'
    release = payload / 'deploy/releases' / version
    metadata = json.loads((release / 'release.json').read_text())
    stamp = json.loads((build / 'versions.json').read_text())
    cover = f'/v/changelog/{version}/worlds.webp'
    if not (site / 'index.html').is_file() or not catalog_path.is_file():
        raise RuntimeError('Production site or releases catalog was not found')
    if metadata['version'] != version or metadata['cover']['path'] != cover:
        raise RuntimeError('Release metadata does not match the selected version')
    if stamp.get('version') != f'v{version}' or stamp.get('sha') != sha:
        raise RuntimeError('Release package contains the wrong build stamp')
    if not (release / 'worlds.webp').is_file():
        raise RuntimeError('Release cover missing from the package')
    catalog = json.loads(catalog_path.read_text())
    archive = releases / version
    previous = [entry for entry in catalog if entry['version'] == version]
    if previous and (not replace_current_sha or previous[0].get('client') == sha):
        verify(origin, version, sha, cover)
        print(f'Hoppak {version} ({sha}) is already deployed')
        return
    page = None
    if replace_current_sha:
        if len(previous) != 1 or [entry for entry in catalog if entry.get('current')] != previous:
            raise RuntimeError('Only the current release can be repaired')
        live = json.loads(download(f'{origin}/play/versions.json?baseline={sha}'))
        old_archive = json.loads((archive / 'versions.json').read_text())
        if (previous[0].get('client') != replace_current_sha or live.get('sha') != replace_current_sha
                or old_archive.get('sha') != replace_current_sha or live.get('version') != f'v{version}'):
            raise RuntimeError('Current client, archive and catalog do not match the expected baseline')
        previous[0]['client'] = sha
        if 'sections' in metadata:
            previous[0]['sections'] = metadata['sections']
    else:
        if archive.exists():
            raise RuntimeError(f'Archive {archive} already exists')
        page = versions_page_path(root, (payload / 'live-versions.html').read_bytes())
        for entry in catalog:
            entry['current'] = False
        metadata.update(path=f'/v/{version}/', play='/play/', current=True,
                        channel='stable', label='Стабильная', client=sha)
        catalog.append(metadata)
    pending_catalog = payload / 'versions.json'
    pending_catalog.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n')

    backups = root / 'backups'
    backups.mkdir(exist_ok=True)
    backup = Path(tempfile.mkdtemp(prefix=f'client-{version}-{sha}-', dir=backups))
    updates = []
    archived = False
    archive_backup = backup / 'release-archive'

    def install(source, destination):
        if destination.exists():
            old = backup / destination.relative_to(root)
            old.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(destination, old)
        else:
            old = None
        updates.append((destination, old))
        atomic_copy(source, destination)

    try:
        with tempfile.TemporaryDirectory(prefix='.client-', dir=releases) as pending:
            archived_build = Path(pending) / 'build'
            shutil.copytree(build, archived_build)
            if replace_current_sha:
                archive.rename(archive_backup)
            archived_build.rename(archive)
            archived = True
        for source in sorted(build.rglob('*')):
            relative = source.relative_to(build)
            if source.is_file() and relative != Path('index.html'):
                install(source, site / relative)
        install(build / 'index.html', site / 'index.html')
        if page:
            install(release / 'worlds.webp', releases / 'changelog' / version / 'worlds.webp')
            install(payload / 'game/versions/versions.html', page)
        install(pending_catalog, catalog_path)
        verify(origin, version, sha, cover)
    except Exception:
        for destination, old in reversed(updates):
            if old is None:
                destination.unlink(missing_ok=True)
            else:
                atomic_copy(old, destination)
        if archived:
            shutil.rmtree(archive)
        if archive_backup.exists():
            archive_backup.rename(archive)
        raise
    print(f'Hoppak {version} ({sha}) verified on production. Previous files: {backup}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, required=True)
    parser.add_argument('--payload', type=Path, required=True)
    parser.add_argument('--version', required=True)
    parser.add_argument('--sha', required=True)
    parser.add_argument('--origin', required=True)
    parser.add_argument('--replace-current-sha', default='')
    args = parser.parse_args()
    publish(args.root, args.payload, args.version, args.sha, args.origin, args.replace_current_sha)
