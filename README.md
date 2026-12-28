# Neat — File Organizer

A lightweight, private file organizer that runs entirely in your browser. Select files from any device or drag and drop them into the page; nothing is uploaded to a server.

## Features

- Sort files automatically into Images, Documents, Videos, Audio, Archives, and Others.
- Export the complete batch as one ZIP with a clean folder for each category.
- Preview and apply sequential batch names, with an optional current-date suffix.
- Detect duplicate files by file name and size, then remove extra copies in one click.
- Search and select files before applying a batch rename.
- Responsive, accessible interface and optional installable PWA support.

## Run locally

The app uses browser APIs and can be served as static files. For local testing, run:

```bash
python3 -m http.server 4173
```

Then open `http://localhost:4173`. It can also be hosted directly on GitHub Pages.

ZIP export loads JSZip from a CDN, so an internet connection is needed for that feature. File selection, categorization, duplicate detection, and rename previews run locally in the browser.
