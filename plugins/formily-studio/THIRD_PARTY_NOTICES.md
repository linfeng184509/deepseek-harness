# Third-party notices

This plugin embeds the browser build of
[element-formily-designer](https://github.com/linfeng184509/element-formily-designer)
at commit `daefa888b5f8d88be06296666db35fbf451d00c4`, used under the MIT
License. Its license text is included at
`designer/LICENSE.element-formily-designer`.

The embedded build is modified only to:

- mount into `#formily-designer-app` instead of `#app`;
- expose the designer engine and schema transformers on
  `window.__FORMILY_DESIGNER__`;
- call `window.__FORMILY_DESIGNER_SAVE__` when the designer saves.

The embedded build bundles Vue, Element Plus, Formily, Monaco Editor, AntV X6,
and other libraries under their respective MIT or Apache-2.0 licenses. The
plugin's own React preview also bundles Formily under the MIT License.
