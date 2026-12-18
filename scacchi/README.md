# Aperture Lichess

Web app per il telefono che scarica le tue partite da Lichess e trova le aperture e le posizioni in cui perdi più punti.
Indirizzo: https://fpier21.github.io/memory-app/scacchi/

- **Partite**: accesso con l'account Lichess (OAuth, più veloce) oppure solo nome utente; scelta di cadenze, periodo e numero massimo. Le partite restano nel browser (IndexedDB).
- **Critiche**: le mosse dopo cui i tuoi risultati crollano rispetto alla posizione precedente, ordinate per punti persi rispetto all'atteso (calcolato dalla differenza Elo). Più sotto, gli errori d'apertura ripetuti nelle partite analizzate dal computer su Lichess.
- **Aperture**: famiglie e varianti (nomi di Lichess) col tuo punteggio reale e atteso.
- **Esplora**: albero delle tue partite su una scacchiera, con le frecce delle mosse giocate (rosse = vanno male), la valutazione del cloud di Lichess e i link alle partite.

Codice in JavaScript senza build (`js/`). `vendor/lib.js` contiene chess.js (BSD-2) e chessground (GPL-3.0): si ricostruisce con `dev/build-vendor.sh`.
