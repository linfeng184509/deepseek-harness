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

test('header files use the C++ grammar and extra extensions map to their language', () => {
  assert.equal(languageForPath('header.h').id, 'cpp')
  assert.equal(languageForPath('stub.pyi').id, 'python')
  assert.equal(languageForPath('module.psm1').id, 'powershell')
  assert.equal(languageForPath('template.phtml').id, 'php')
  assert.equal(languageForPath('tasks.rake').id, 'ruby')
})

test('heritage extraction covers Kotlin, Ruby, PHP, and C++ containers', async () => {
  const samples = {
    'a.kt': 'class Child : Base() { fun hello() {} }\n',
    'a.rb': 'class Child < Base\n  def hello; end\nend\n',
    'a.php': '<?php\nclass Child extends Base implements Iface { function hello() {} }\n',
    'a.cpp': 'class Child : public Base { public: void hello(); };\n',
  }
  for (const [file, source] of Object.entries(samples)) {
    const language = languageForPath(file)
    const tree = await parseSource(language, source)
    try {
      const facts = extractFileFacts(tree.rootNode, { filePath: file, language })
      assert.ok(facts.heritage.some(item => item.name === 'Base'), `${file}: ${JSON.stringify(facts.heritage)}`)
    } finally {
      tree.delete()
    }
  }
})

test('import extraction covers Kotlin and PHP bindings', async () => {
  const kotlin = await parseSource(languageForPath('a.kt'), 'import foo.bar.Baz\nimport x.Y as Z\n')
  try {
    const facts = extractFileFacts(kotlin.rootNode, { filePath: 'a.kt', language: languageForPath('a.kt') })
    assert.ok(facts.imports.some(item => item.local === 'Baz' && item.source === 'foo.bar.Baz'))
    assert.ok(facts.imports.some(item => item.local === 'Z' && item.source === 'x.Y'))
  } finally {
    kotlin.delete()
  }
  const php = await parseSource(languageForPath('a.php'), '<?php\nuse Foo\\Bar as Baz;\n')
  try {
    const facts = extractFileFacts(php.rootNode, { filePath: 'a.php', language: languageForPath('a.php') })
    assert.ok(facts.imports.some(item => item.local === 'Baz' && item.source === 'Foo\\Bar'), JSON.stringify(facts.imports))
  } finally {
    php.delete()
  }
})
