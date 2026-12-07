import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_SEARCH_OPTIONS, findTextMatches, findBoardMatches } from '../pizarra-sync/packages/client-web/src/board-search-model.ts'

test('board find treats punctuation literally and reports each occurrence', () => {
  const text = 'C++ [a.b] C++ [axb]'
  assert.deepEqual(findTextMatches(text, 'C++'), [{ start:0,end:3 },{ start:10,end:13 }])
  assert.deepEqual(findTextMatches(text, '[a.b]'), [{ start:4,end:9 }])
  assert.deepEqual(findTextMatches(text, '   '), [])
})
test('case, accents and whole-word filters preserve original UTF-16 ranges', () => {
  const text = '😀 Árbol árbol arbol arboleda'
  assert.deepEqual(findTextMatches(text, 'arbol').map(match=>text.slice(match.start,match.end)), ['Árbol','árbol','arbol','arbol'])
  assert.equal(findTextMatches(text,'arbol',{...DEFAULT_SEARCH_OPTIONS,wholeWord:true}).length,3)
  assert.equal(findTextMatches(text,'árbol',{...DEFAULT_SEARCH_OPTIONS,matchCase:true,matchAccents:true}).length,1)
  assert.deepEqual(findTextMatches('Cafe\u0301', 'café'),[{start:0,end:5}])
})
test('find orders occurrences inside every item, including items whose rendering is collapsed', () => {
  assert.deepEqual(findBoardMatches([{id:'hidden',text:'nube / nube'},{id:'visible',text:'NÚBE'}],'nube'),[
    {id:'hidden',start:0,end:4,occurrence:0}, {id:'hidden',start:7,end:11,occurrence:1},
    {id:'visible',start:0,end:4,occurrence:0},
  ])
})
