import assert from 'node:assert/strict'
import test from 'node:test'
import { languageForPath } from '../src/languages.js'
import { parseSource } from '../src/treesitter.js'
import { extractFileFacts } from '../src/extract.js'

const SAMPLES = {
  'sample.sh': 'foo() { echo hi; }\nfoo\n',
  'sample.ps1': 'function Get-Thing { Write-Output 1 }\nGet-Thing\n',
  'Sample.kt': 'fun main() { println("hi") }\nclass Greeter { fun hello() {} }\n',
  'sample.c': 'int helper(void) { return 1; }\nint main(void) { return helper(); }\n',
  'sample.cpp': 'class Greeter { public: void hello(); };\nvoid Greeter::hello() {}\nint main() { return 0; }\n',
  'sample.rb': 'class Greeter\n  def hello\n    greet\n  end\nend\ndef greet\nend\n',
  'sample.php': '<?php\nfunction greet() { return 1; }\nclass Greeter { function hello() { greet(); } }\n',
}

for (const [file, source] of Object.entries(SAMPLES)) {
  test(`parses and extracts ${file}`, async () => {
    const language = languageForPath(file)
    assert.ok(language, `no language for ${file}`)
    const tree = await parseSource(language, source)
    try {
      const facts = extractFileFacts(tree.rootNode, { filePath: file, language })
      assert.ok(facts.symbols.length > 0, `no symbols for ${file}`)
    } finally {
      tree.delete()
    }
  })
}
