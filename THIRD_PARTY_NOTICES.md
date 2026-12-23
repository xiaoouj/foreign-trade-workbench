# Third-party notices

The MIT license at the repository root covers the project's original source.
Dependencies installed through npm retain their own licenses; their upstream license files and notices must be preserved in redistributed builds.

The runtime uses mammoth, mysql2, pdf-parse, pdfjs-dist and xlsx, with versions and integrity hashes recorded in package-lock.json. The optional connectors have a separate package.json and are not installed by the main application.

## 3D container planning

The planner in `public/packing/` uses a standalone layout engine and draws the views with the browser's Canvas API. It reads saved positions directly, including older snapshots. The previous third-party solver marked GPL-3.0 with the Commons Clause, its adapters and its bundled graphics library remain excluded.

## Lucide icons

The navigation contains Lucide-derived SVG icons under the ISC license, including Feather-derived icons under MIT. Attribution and license terms are preserved in `public/licenses/lucide.txt`.
