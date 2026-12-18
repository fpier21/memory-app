# Memoria

Foto e note sul telefono, collegate tra loro e ricercabili per significato. Tutto gira **in locale**: nessun server, nessun account, i dati non lasciano il dispositivo.

## Cosa fa

- **Note in Markdown** con `[[collegamenti]]`, `![[foto incorporate]]`, `#tag` e liste di controllo. Quando scrivi `[[` compaiono i suggerimenti.
- **Foto** dalla galleria, dalla fotocamera o da *Condividi → Memoria* in qualsiasi app Android. Data, luogo e fotocamera vengono letti dall'EXIF e i doppioni vengono riconosciuti.
- **Collegamenti stile Obsidian:** “Citato in” (backlink), link aggiornati quando cambi un titolo, vista a grafo.
- **Ricerca ibrida:**
  - per parole: tollera prefissi, piccoli errori e accenti;
  - per significato, opzionale: le note con *multilingual-e5-small*, le foto con *SigLIP 2*, che capisce l'italiano;
  - testo dentro le foto (OCR, Tesseract in italiano).
- **Import** da Google Keep (zip di Takeout), da file Markdown/testo e da vault Obsidian.
- **Backup** in uno zip che si apre anche come vault di Obsidian.

## Uso

1. Apri il sito da Chrome su Android, poi menu ⋮ → **Installa app** (o “Aggiungi a schermata Home”).
2. Da *Altro* puoi importare Keep e attivare la ricerca per significato, che scarica una volta circa 500–600 MB di modelli.
3. Esporta un backup ogni tanto: i dati vivono solo nel browser di quel telefono.

## Struttura

| Percorso | Contenuto |
|---|---|
| `index.html`, `css/`, `js/` | l'app (JavaScript moderno, senza build) |
| `sw.js` | offline + ricezione delle condivisioni (share target) |
| `js/ai-worker.js` | modelli di IA in un Web Worker (transformers.js) |
| `vendor/` | librerie già impacchettate (transformers.js/ONNX Runtime, Tesseract, MiniSearch, marked, DOMPurify, JSZip, exifr) |
| `dev/` | script per ricostruire `vendor/` e test end-to-end (Playwright) |

I modelli vengono scaricati da Hugging Face al primo utilizzo e restano nella cache del browser:

- [`Xenova/multilingual-e5-small`](https://huggingface.co/Xenova/multilingual-e5-small)
- [`onnx-community/siglip2-base-patch16-256-ONNX`](https://huggingface.co/onnx-community/siglip2-base-patch16-256-ONNX)

## Sviluppo

```sh
cd dev && npm ci && ./build-vendor.sh        # ricostruisce vendor/
python3 -m http.server -d .. 8000            # poi apri http://localhost:8000
python3 test/e2e.py                          # test (richiede playwright + Chrome)
```

Quando modifichi i file dell'app, aumenta `VERSION` in `sw.js`, così i telefoni scaricano la nuova versione.
