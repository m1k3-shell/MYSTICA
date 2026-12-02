<p align="center"><img src="build/icon.png" width="140" alt="MYSTICA"></p>
<h1 align="center">MYSTICA</h1>
<p align="center"><b>Convertitore universale di file per Windows e macOS, con menù circolare.</b><br>
Clicca su un file per selezionarlo, poi tieni premuto <kbd>Tab</kbd> e fai clic destro: scegli il formato, il file convertito compare nella stessa cartella.</p>

<p align="center"><a href="https://ko-fi.com/P4P02BM5IS"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Sostieni MYSTICA su Ko-fi"></a></p>

<p align="center"><img src="docs/menu.png" width="420" alt="Menù circolare di MYSTICA"></p>

## Come si usa

1. Avvia MYSTICA: resta in silenzio nella barra di sistema (icona vicino all'orologio).
2. In Esplora file (o sul Desktop) **clicca sul file per selezionarlo**.
3. Solo dopo, **tieni premuto Tab e fai clic destro** sul file selezionato.
4. Compare subito il menù circolare con i formati principali: puoi lasciare Tab e cliccare la conversione che vuoi.
   Lo spicchio **+** apre il pannello completo con tutti i formati, la compressione e i formati social.
5. Il file convertito viene salvato **accanto all'originale**. Un clic in un punto qualsiasi dello schermo (o <kbd>Esc</kbd>) chiude MYSTICA.

Il gesto vale solo in Esplora file e sul Desktop. Il clic destro normale e il tasto Tab da solo continuano a funzionare come sempre; Alt+Tab, Ctrl+Tab e Shift+Tab non vengono toccati.
Dal menù dell'icona nella barra di sistema puoi anche scegliere **Converti file…**. Chi preferisce la tastiera può impostare una scorciatoia in `%APPDATA%MYSTICAsettings.json` (es. `"shortcut": "Control+Shift+Space"`): sarà attiva solo con Esplora file o il Desktop in primo piano.

Se qualcosa non funziona, `%APPDATA%MYSTICAmystica.log` registra gli eventi dell'app (mai il contenuto dei file).

## Cosa converte

Oltre 300 combinazioni verificate automaticamente a ogni versione (`npm test`).

| Tipo | In ingresso | In uscita |
|---|---|---|
| Immagini | JPG, PNG, WEBP, AVIF, GIF, TIFF, BMP, ICO, SVG, HEIC/HEIF, TGA, PSD, DDS, EXR, HDR, JP2, JXL, QOI, PCX, XCF e decine di formati storici | JPG, PNG, WEBP, AVIF, GIF, TIFF, BMP, ICO, TGA, PSD, DDS, CUR, HDR, EXR, JP2, JXL, QOI, JFIF, JPE, JIF, JFI, PCX, PPM, PGM, PBM, PNM, PAM, PFM, WBMP, XPM, XBM, SGI, RAS, SUN, RGB, RGBA, RGBO, YUV, UYVY, MAP, PAL, PDB, PICON, G3, G4, FAX, JPS, PCT, PCD, OTB, PGX, SIX, FTS, MNG, VIFF, XV, MTV, RGF, IPL, VIPS, HRZ, PALM |
| Vettoriale e CAD | SVG, immagini (vettorializzate) | SVG, EPS, PS, AI, DXF, PDF vettoriale da SVG, EMF³, WMF³, PLT³ |
| Video | MP4, MOV, MKV, WEBM, AVI, WMV, FLV, M4V, MPG, 3GP, TS, MTS, OGV, VOB… | MP4, MOV, MKV, WEBM, AVI, WMV, FLV, M4V, OGV, MPG, 3GP, TS, M2TS, VOB, ASF, F4V, GIF + solo audio |
| Audio | MP3, WAV, FLAC, M4A, AAC, OGG, OPUS, WMA, AIFF, AMR, AC3… | MP3, WAV, FLAC, M4A, AAC, OGG, OPUS, AIFF, WMA, AC3, MP2, M4R, MKA, CAF, AU, WV, TTA, W64, OGA, SPX |
| Documenti | TXT, MD, HTML, DOCX, DOC¹, ODT¹, RTF¹, DOCM¹, DOT¹… | PDF, DOCX, HTML, MD, TXT, immagini (una per pagina), ODT¹, RTF¹, DOC¹, DOCM¹, DOTX¹, DOT¹, OTT¹, FODT¹, SXW¹ |
| Ebook | EPUB, FB2, MOBI², AZW3², LRF², PDB²… | EPUB, FB2, MOBI², AZW3², LRF², PDB², RB², SNB², TCR² |
| PDF (e AI) | PDF, AI | JPG, PNG, WEBP, TIFF (una per pagina), DOCX, TXT, HTML, MD, EPUB, FB2, ODT¹, RTF¹ |
| Fogli e presentazioni¹ | XLSX, XLS, ODS, PPTX, PPT, ODP… | PDF, XLSX, XLS, ODS, CSV, HTML, PPTX, PPT, ODP, immagini |
| Font | TTF, OTF, WOFF, WOFF2, EOT | TTF, WOFF, WOFF2, EOT, SVG |
| Dati | JSON, YAML, CSV, TSV | JSON, YAML, CSV, TSV, XLSX¹, PDF¹ |
| Qualsiasi file | tutto | ZIP |

Le immagini si possono anche incorporare a piena qualità in PDF, DOCX, HTML, EPUB e FB2.

Alcuni formati usano programmi gratuiti esterni: se sono installati MYSTICA li usa da solo, altrimenti te li propone quando servono.
¹ [LibreOffice](https://www.libreoffice.org/) · ² [Calibre](https://calibre-ebook.com/) · ³ [Inkscape](https://inkscape.org/)

Non supportati (nessun motore libero affidabile): scrittura HEIC, JBIG, XWD, XPS/OXPS, DJVU, ABW, KWD, AW, SK/SK1, FIG, CGM.

**Compressione** — immagini (JPG, PNG, WEBP, AVIF, TIFF), video e audio, con livelli *Senza perdita / Leggera / Bilanciata / Massima*. Se il file compresso non risulta più leggero, MYSTICA non crea nulla e te lo dice.

**Social** — ritaglio intelligente e ridimensionamento per foto profilo, copertine e post di Instagram, Facebook, X, LinkedIn, YouTube, TikTok, WhatsApp, Twitch, Pinterest e Discord.

**Video** — dove possibile scegli la qualità (Originale, 2160p, 1440p, 1080p, 720p, 480p, 360p; mai superiore all'originale).

## Qualità

- Quando il formato lo consente la conversione è **senza perdita**: i video vengono *rimontati* senza ricodifica (es. MP4 → MOV/MKV), i JPEG vengono inseriti nei PDF senza ricompressione, PNG/TIFF/WEBP/AVIF lossless restano identici pixel per pixel.
- Quando una ricodifica è inevitabile MYSTICA usa la massima qualità (JPEG 95 4:4:4, H.264 CRF 17, MP3 V0…), conserva profilo colore e metadati.
- Se qualcosa **deve** andare perso (trasparenza, animazione, colori, risoluzione, impaginazione) compare un avviso che spiega cosa e puoi **accettare o rifiutare** prima che venga scritto qualsiasi file.

## Il file originale non viene mai toccato

1. L'originale è aperto solo in lettura e non viene mai passato a un motore come destinazione.
2. Il risultato viene scritto in una cartella temporanea privata; LibreOffice lavora su una copia.
3. Il file finito viene pubblicato nella cartella dell'originale con **creazione esclusiva**: se il nome esiste già diventa `nome (2).ext`. Nessun file esistente può essere sovrascritto.
4. Prima e dopo ogni conversione viene confrontata l'impronta dell'originale (dimensione, data, SHA‑256).

Tutto avviene **in locale**: nessun file viene caricato su Internet.

## Installazione

Scarica l'ultima versione dalla pagina [Releases](../../releases/latest):

- **Windows** — `MYSTICA-Setup-x.y.z.exe` (installer) oppure `MYSTICA-Portable-x.y.z.exe`.
  L'app non è firmata: al primo avvio SmartScreen può mostrare un avviso → *Ulteriori informazioni → Esegui comunque*.
- **macOS** — `MYSTICA-x.y.z-mac-arm64.dmg` (Apple Silicon) o `-x64.dmg` (Intel).
  L'app non è firmata con un certificato Apple: dopo averla copiata in Applicazioni esegui una volta `xattr -cr /Applications/MYSTICA.app`, poi concedi il permesso **Automazione → Finder** (per leggere il file selezionato). Su macOS la scorciatoia è <kbd>⌃</kbd><kbd>Q</kbd> ed è sempre attiva.
  La versione macOS è compilata e il motore è verificato automaticamente, ma non è stata provata a mano su un Mac.

## Sostieni il progetto

MYSTICA è gratuito e open source. Se ti è utile puoi offrirmi un caffè: dal piccolo pulsante **♥ Sostieni** nel menù circolare, dalla voce nella barra di sistema, oppure qui:

[![Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/P4P02BM5IS)

## Sviluppo

```bash
npm install
npm run helper   # solo Windows: compila il componente nativo (native/win/helper.cs)
npm start        # avvia l'app
npm test         # prova il motore: tutte le conversioni dichiarate + verifica che gli originali restino identici
npm run dist:win # crea installer e versione portable in dist/
```

Struttura: `src/main/engine` (motore: immagini con libvips/sharp e ImageMagick WASM, vettorializzazione con potrace, video e audio con FFmpeg, PDF con pdf.js e pdf-lib, font con fonteditor-core, documenti con Chromium/mammoth/LibreOffice, ebook con Calibre), `src/main` (app Electron, gesto, selezione), `src/renderer` (menù circolare), `native/win` (gesto Tab + clic destro, lettura della selezione di Esplora file).

## Licenza

MIT. Include FFmpeg (GPL/LGPL, binario separato), libvips, pdf.js e altri componenti open source con le rispettive licenze.
