# Matita

Gioco di disegno guidato nel browser: traccia la linea tratteggiata, il tratto si colora in base
alla precisione, poi premi **Valuta il disegno** per ottenere punteggio e stelle. Nove livelli,
tre percorsi, progressi salvati in `localStorage`.

La radice `index.html` è la landing con il gioco guidato. La schermata **«Come vuoi giocare?»** sta
in `scegli/` e porta alle due modalità: **Da solo** (`index.html`) o **Insieme agli amici**
(`duo.html`). In compagnia si apre una stanza con codice, c'è una sola tela condivisa con la traccia da
seguire e tutto è sincronizzato in tempo reale, ognuno col suo colore.

Nessuna build: HTML, CSS e JavaScript. L'unica libreria è PeerJS, inclusa in `js/vendor/`.

## Disegnare con gli amici

1. Apri `duo.html` e premi **Crea una stanza**: ottieni un codice di cinque caratteri e un colore.
2. Condividi il link (`Copia link`): chi lo apre entra nella stessa stanza e sulla stessa tela.
   Possono entrare fino a 9 amici insieme a chi crea la stanza (10 persone in tutto).
3. Scegliete il disegno da seguire e coloratelo insieme: ogni tratto compare sullo schermo
degli altri mentre viene disegnato, e i puntini colorati mostrano dove stanno disegnando.

Strumenti della tela (tela 1400×1000, più grande e a tutto schermo con **Schermo pieno**):

- **Matita**: disegno a mano libera con spessore a scelta.
- **Gomma**: cancella tratti, forme e riempimenti che tocca, anche degli altri.
- **Secchio**: riempie di colore la zona chiusa su cui fai clic.
- **Linea** e **Triangolo**: si trascinano sulla tela per disegnare la forma.
- **Testo**: fai clic sulla tela, scrivi la frase e compare nel punto scelto con il colore e lo
  spessore attivi; la gomma cancella anche le scritte.
- **Foto o GIF**: importa un'immagine dal dispositivo (JPG, PNG, WebP o GIF fino a 2,5 MB). Le foto
  vengono ridotte a 800 px per lato e sincronizzate con gli altri; le GIF si animano sulla tela.
  Appena importata l'immagine è selezionata: trascinala per spostarla e tira il cerchietto in
  basso a destra per ingrandirla o rimpicciolirla (le proporzioni restano uguali e l'immagine
  resta dentro la tela). Con **Sposta** puoi riprendere in qualsiasi momento una foto o GIF.
  Posizione e dimensione viaggiano in tempo reale a tutti. La gomma cancella anche le immagini.
- **Colori infiniti**: palette di 8 colori più il riquadro arcobaleno per qualsiasi colore.
- **Tela vuota** tra i disegni: nessuna traccia, si disegna quello che si vuole.
- **Scarica disegno** salva un PNG 2000×1429 con tutto ciò che avete fatto insieme.
- **Annulla** toglie l'ultimo tuo tratto; **Pulisci tutto** svuota la tela per tutti.

Il collegamento usa WebRTC: chi crea la stanza fa da centro, gli amici si collegano a lui e i
messaggi vengono inoltrati a tutti. La segnalazione passa dal cloud pubblico di PeerJS, i disegni
viaggiano diretti tra i browser. Nessun tratto viene salvato su un server. Le reti che bloccano il
P2P (alcune reti aziendali o mobili molto restrittive) possono impedire il collegamento.

## Tema di Natale

Dal **17 dicembre 2026 alle 18:00** fino alla fine del **31 dicembre 2026** (ora locale del
dispositivo) il sito si veste a festa da solo, senza toccare i file:

- palette verde pino, rosso e oro, ghirlanda di luci sotto l'header e neve animata su tutte le pagine;
- musica di Natale sintetizzata (Jingle Bells) con pulsante **♪ Musica di Natale** in basso a destra
  (parte al primo clic o tasto, si può spegnere e la scelta resta salvata);
- **blocchi di Natale** nella home: tre disegni nuovi (Albero di Natale, Pupazzo di neve, Cometa)
  sempre sbloccati e presenti anche nella tela condivisa, conto alla rovescia e biglietto di auguri
  da scaricare in PNG;
- striscia di auguri in alto con i giorni che mancano a Natale.

Alla fine del 31 dicembre il tema si spegne da solo: la pagina si ricarica senza decorazioni, neve
e musica. Per provarlo fuori orario: `?natale=1` lo forza, `?natale=0` lo spegne.

## Giocare in locale

Apri `index.html` nel browser, oppure servi la cartella:

```bash
python -m http.server 8000
# http://localhost:8000
```

## GitHub Pages

Il sito è statico e viene servito direttamente dal branch `main` (root della repo):

- Gioco da solo: <https://gattoitA-lab.github.io/matita/>
- «Come vuoi giocare?»: <https://gattoitA-lab.github.io/matita/scegli/>
- Disegno in due: <https://gattoitA-lab.github.io/matita/duo.html>

## Struttura

| File | Contenuto |
| --- | --- |
| `index.html` | Landing e gioco guidato in solitaria |
| `scegli/index.html` | Schermata «Come vuoi giocare?» con le due modalità |
| `styles.css` | Stile, layout responsive |
| `css/natale.css` | Tema di Natale (attivo solo con la classe `.natale`) |
| `js/natale.js` | Finestra di date, neve, musica, blocchi e biglietto di Natale |
| `js/levels.js` | Forme dei nove livelli e percorsi |
| `js/game.js` | Canvas, input, punteggio, stelle, progressi |
| `duo.html` | Pagina del disegno condiviso |
| `js/duo.js` | Stanze con più amici, sincronizzazione, strumenti (matita, gomma, secchio, forme) |
| `js/vendor/peerjs.min.js` | PeerJS 1.5.5 per il collegamento WebRTC |
