# UI foundation third-party notices

Socrates M00–M01 adopts the independently published `@base-ui/react` 1.9.0 package from https://github.com/mui/base-ui. It is imported normally through the package manager, not copied from Multica. The package and transitive dependencies retain their license files in installed distributions.

## @base-ui/react 1.9.0

```text
MIT License

Copyright (c) 2019 Material-UI SAS

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

```

Multica remains a source/behavior reference only. Its source, styling, icons and documentation images are not included in the Socrates product. See [reuse decisions](reuse-decisions.md) for candidate versions, original licenses and decisions.

## Workspace browser and conversation actions

The [bundled notices](../apps/desktop/public/workspace-licenses.txt) include the licenses for the packages used by this feature. The build ships the text at `workspace-licenses.txt`.

- File icons come from [React Symbols](https://github.com/pheralb/react-symbols) 1.4.2, based on Miguel Solorio's [Symbols](https://github.com/miguelsolorio/vscode-symbols), and [Lucide](https://github.com/lucide-icons/lucide). The tree uses TanStack Virtual. Menus use Base UI.
- Text and document previews use lowlight with highlight.js, react-markdown with remark-gfm, Papa Parse, fflate, PDF.js and image-size. The fixed-camera renderer uses Three.js with locally bounded geometry decoders.
- Window routing uses the official Tauri Deep Linking and Single Instance plugins.
