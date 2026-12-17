#!/usr/bin/env python3
"""Check local links/assets in generated HTML, including standalone courses."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
import hashlib
import json
import sys

root = Path(sys.argv[1] if len(sys.argv) > 1 else '_site').resolve()
origin = 'https://bynaryman.github.io'
errors = []
css_versions = {
    path.resolve(): hashlib.sha256(path.read_bytes()).hexdigest()[:16]
    for path in (root / 'assets/css').glob('*.css')
}
class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []
        self.ids = set()
    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if attrs.get('id'):
            if attrs['id'] in self.ids:
                errors.append(f'{current}: duplicate id {attrs["id"]}')
            self.ids.add(attrs['id'])
        if not current.startswith(('assets/', 'apps/')):
            for element_id in attrs.get('aria-controls', '').split():
                self.links.append('#' + element_id)
            if tag == 'img' and 'data-zoomable' in attrs and not attrs.get('alt'):
                errors.append(f'{current}: zoomable image without alt text')
            if tag == 'iframe' and not attrs.get('title'):
                errors.append(f'{current}: iframe without a title')
        for attr in ['href', 'src', 'poster', 'data-zoom-src']:
            if attrs.get(attr): self.links.append(attrs[attr])
        if attrs.get('srcset'):
            self.links.extend(item.strip().split()[0] for item in attrs['srcset'].split(',') if item.strip())

pages = {}
for path in root.rglob('*.html'):
    current = path.relative_to(root).as_posix()
    page = Page()
    page.feed(path.read_text())
    pages[current] = page
for current, page in pages.items():
    for href in page.links:
        url = urlsplit(urljoin(origin + '/' + current, href))
        if url.scheme not in ['http', 'https'] or url.netloc != 'bynaryman.github.io': continue
        target = root / unquote(url.path).lstrip('/')
        if target.is_dir(): target /= 'index.html'
        if not target.is_file():
            errors.append(f'{current}: missing {href}')
        elif target.resolve() in css_versions and url.query != css_versions[target.resolve()]:
            errors.append(f'{current}: stale stylesheet version {href}')
        elif url.fragment and target.suffix == '.html':
            key = target.relative_to(root).as_posix()
            # Slide routers and PDF-style page fragments are handled by JavaScript.
            if not key.startswith('assets/') and not url.fragment.startswith(('/', ':~:')) and unquote(url.fragment) not in pages[key].ids:
                errors.append(f'{current}: missing anchor {href}')

home = (root / 'index.html').read_text()
for unwanted in ['googletagmanager.com', 'badge.dimensions.ai', 'MathJax-script', 'd41d8cd98f00b204e9800998ecf8427e']:
    if unwanted in home: errors.append(f'Homepage unexpectedly contains {unwanted}')
draft_slugs = ['codez-for-annotated-research-figures', 'layout-feedback-that-changed-the-optimizer', 'mlir-loop-to-silicon-with-visible-arithmetic', 'ttihp-accumulator-variants', 'openroad-placement-as-a-visual-medium', 'suf-as-a-reproducible-software-to-silicon-instrument']
for slug in draft_slugs:
    if any(slug in name for name in pages): errors.append(f'Deferred blog draft was published: {slug}')

# The correction tool is served as a standalone file, never advertised in the
# navigation, search index, feeds or sitemap. Check generated output, including
# the generated search data, instead of relying solely on front matter.
source = Path(__file__).resolve().parents[1]
tools = list((source / 'assets/courses/opc').glob('correction-*.html'))
unlisted = {root / path.relative_to(source) for path in tools}
for tool in tools:
    built = root / tool.relative_to(source)
    if not built.is_file() or built.read_bytes() != tool.read_bytes():
        errors.append('Missing or modified standalone OPC correction tool')
for path in root.rglob('*'):
    if path in unlisted or path.suffix not in {'.html', '.xml', '.js', '.json'}:
        continue
    content = path.read_bytes()
    if any(tool.name.encode() in content for tool in tools):
        errors.append(f'{path.relative_to(root)}: public reference to the unlisted OPC tool')

# Standalone application bundles are already built. Jekyll must preserve their bytes.
app = root / 'apps/tr-rack'
manifest = app / 'release.json'
if not manifest.is_file():
    errors.append('TR-Rack release manifest is missing')
else:
    for name, checksum in json.loads(manifest.read_text(encoding='utf-8'))['files'].items():
        asset = (app / name).resolve()
        if not asset.is_relative_to(app) or not asset.is_file():
            errors.append(f'TR-Rack public asset is missing or invalid: {name}')
        elif hashlib.sha256(asset.read_bytes()).hexdigest() != checksum:
            errors.append(f'TR-Rack public asset was modified during site build: {name}')
if errors:
    print('\n'.join(sorted(set(errors))))
    sys.exit(1)
print(f'Checked {len(pages)} HTML files: local links, assets, stylesheet versions, anchors, IDs, homepage scripts, draft exclusions, unlisted OPC tool, and TR-Rack release checksums pass.')
