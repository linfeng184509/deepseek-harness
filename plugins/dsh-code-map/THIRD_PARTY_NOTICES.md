# Third-party notices

This bundle vendors prebuilt WebAssembly artifacts and the JavaScript runtime of
the tree-sitter project so it can be installed as a plain directory without a
package-manager run. All vendored components are MIT licensed.

## web-tree-sitter

- File: `vendor/web-tree-sitter.js`, `vendor/web-tree-sitter.wasm`
- Version: 0.26.9
- Source: https://github.com/tree-sitter/tree-sitter (`lib/binding_web`)
- License: MIT (see `vendor/LICENSE.web-tree-sitter`)

## tree-sitter grammars

Grammar wasm binaries are copied from the o143code runtime parser directory
(`.o143code/parsers`) which contains upstream tree-sitter builds.

| File | Upstream project | License |
| --- | --- | --- |
| `vendor/parsers/tree-sitter-typescript.wasm` | https://github.com/tree-sitter/tree-sitter-typescript | MIT |
| `vendor/parsers/tree-sitter-tsx.wasm` | https://github.com/tree-sitter/tree-sitter-typescript | MIT |
| `vendor/parsers/tree-sitter-javascript.wasm` | https://github.com/tree-sitter/tree-sitter-javascript | MIT |
| `vendor/parsers/tree-sitter-python.wasm` | https://github.com/tree-sitter/tree-sitter-python | MIT |
| `vendor/parsers/tree-sitter-go.wasm` | https://github.com/tree-sitter/tree-sitter-go | MIT |
| `vendor/parsers/tree-sitter-rust.wasm` | https://github.com/tree-sitter/tree-sitter-rust | MIT |
| `vendor/parsers/tree-sitter-java.wasm` | https://github.com/tree-sitter/tree-sitter-java | MIT |
| `vendor/parsers/tree-sitter-kotlin.wasm` | https://github.com/fwcd/tree-sitter-kotlin | MIT |
| `vendor/parsers/tree-sitter-c.wasm` | https://github.com/tree-sitter/tree-sitter-c | MIT |
| `vendor/parsers/tree-sitter-cpp.wasm` | https://github.com/tree-sitter/tree-sitter-cpp | MIT |
| `vendor/parsers/tree-sitter-ruby.wasm` | https://github.com/tree-sitter/tree-sitter-ruby | MIT |
| `vendor/parsers/tree-sitter-php.wasm` | https://github.com/tree-sitter/tree-sitter-php | MIT |
| `vendor/parsers/tree-sitter-bash.wasm` | https://github.com/tree-sitter/tree-sitter-bash | MIT |
| `vendor/parsers/tree-sitter-powershell.wasm` | https://github.com/airbus-cert/tree-sitter-powershell | MIT |

## MIT license text

Copyright (c) tree-sitter contributors.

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
