import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

test('swap detail button names the shift and excludes the decorative brand logo', () => {
  const source = readFileSync(new URL('../components/features/swaps/SwapRequestList.tsx', import.meta.url), 'utf8')
  const tree = ts.createSourceFile('SwapRequestList.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const matches: ts.JsxElement[] = []
  function visit(node: ts.Node) {
    if (ts.isJsxElement(node) && node.openingElement.tagName.getText(tree) === 'button' &&
      node.openingElement.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText(tree) === 'onClick' && prop.getText(tree).includes('select(swap)') && node.openingElement.attributes.properties.some(attribute => ts.isJsxAttribute(attribute) && attribute.name.getText(tree) === 'aria-label'))) matches.push(node)
    ts.forEachChild(node, visit)
  }
  visit(tree)
  assert.equal(matches.length, 1)
  const button = matches[0]
  const attrs = button.openingElement.attributes.properties
  assert.ok(attrs.some(prop => ts.isJsxAttribute(prop) && prop.name.getText(tree) === 'aria-label' && prop.initializer?.getText(tree) === '{title}'))
  const hiddenLogo = button.children.some(child => ts.isJsxElement(child) &&
    child.openingElement.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText(tree) === 'aria-hidden' && prop.initializer?.getText(tree) === '"true"') &&
    child.getText(tree).includes('{initials}'))
  assert.ok(hiddenLogo)
})
