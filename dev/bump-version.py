#!/usr/bin/env python3
"""Imposta VERSION in sw.js all'impronta dei file dell'app.
Va lanciato prima di ogni commit che cambia l'app: così i telefoni vedono l'avviso "Aggiorna"."""
import hashlib, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
files = sorted(p for p in root.rglob('*') if p.is_file()
               and not any(part in ('.git', 'dev', 'node_modules', 'scacchi') for part in p.relative_to(root).parts)
               and p.name != 'sw.js' and p.suffix not in ('.md',))
h = hashlib.sha256()
for p in files:
    h.update(str(p.relative_to(root)).encode()); h.update(p.read_bytes())
v = h.hexdigest()[:10]
sw = root / 'sw.js'
s = sw.read_text()
s2 = re.sub(r"const VERSION = '[^']*';", f"const VERSION = '{v}';", s, count=1)
sw.write_text(s2)
print('VERSION =', v, '(invariata)' if s == s2 else '')
