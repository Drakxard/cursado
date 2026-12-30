import assert from "node:assert/strict"
import test from "node:test"
import { assignImportantBoard, archiveExpiredImportantTask, importantTaskProgress, readImportantTasks, writeImportantTasks, type ImportantTask } from "../lib/important-tasks.ts"
import { folderFixture } from "./helpers/synthesis-folder-fixture.mts"

const task: ImportantTask = { id: "one", text: "Parcial", startDate: "2026-10-10", dueDate: "2026-10-20", url: "https://example.com", topics: ["Unidad 1"] }

test("assigning a container board preserves its identity, PDFs, existing topics and inline rename", async () => {
  const { root, files } = folderFixture()
  await writeImportantTasks(root, [task, { ...task, id: 'two', topics: [] }])
  const board = { boardId: 'local:important-existing-board', name: 'SYN - Teoría', topic: { cooperationSubjectId: 'syn', cooperationWeekNumber: 12, pdfReferences: [{ materialId: 1, subjectId: 'syn', fileName: 'unidad.pdf', workspaceFileId: null }] } }
  const content = new Blob(['existing drawing'])
  files.set('progreso/pizarras/existing-board.json', content)
  await assignImportantBoard(root, 'one', board)
  await assignImportantBoard(root, 'one', board)
  const tasks = await readImportantTasks(root)
  assert.deepEqual(tasks[0].topics, ['Unidad 1', board.name])
  assert.equal(tasks[0].topicBoardIds?.length, 2)
  assert.equal(tasks[0].topicBoardIds?.[1], 'existing-board')
  assert.deepEqual(tasks[0].topicBoardContexts?.['existing-board'], board.topic)
  assert.deepEqual(tasks[1].topics, [])
  tasks[0].topics[1] = 'Repaso'
  await writeImportantTasks(root, tasks)
  assert.equal((await readImportantTasks(root))[0].topicBoardIds?.[1], 'existing-board')
  assert.equal(files.get('progreso/pizarras/existing-board.json'), content)
  await assert.rejects(assignImportantBoard(root, 'missing', board), /ya no existe/)
})

test("important tasks archive after two calendar days at zero, preserving their deadline and boards", async () => {
  const linked = { ...task, topicBoardIds: ["board-one"] }
  assert.equal(archiveExpiredImportantTask(linked, new Date(2026, 9, 20)), linked)
  assert.equal(archiveExpiredImportantTask(linked, new Date(2026, 9, 21, 23, 59)), linked)
  const archived = archiveExpiredImportantTask(linked, new Date(2026, 9, 22))
  assert.ok(archived.archivedAt)
  assert.deepEqual({ ...archived, archivedAt: undefined }, { ...linked, archivedAt: undefined })
  assert.equal(archiveExpiredImportantTask(archived, new Date(2026, 9, 25)), archived)
  const { root } = folderFixture()
  await writeImportantTasks(root, [archived])
  assert.deepEqual(await readImportantTasks(root), [archived])
})

test("important tasks persist all fields in the authorized workspace folder", async () => {
  const { root, files } = folderFixture()
  assert.deepEqual(await readImportantTasks(root), [])
  await writeImportantTasks(root, [task])
  assert.ok(files.has("progreso/importantes.json"))
  assert.deepEqual(await readImportantTasks(root), [task])
  await writeImportantTasks(root, [])
  assert.deepEqual(await readImportantTasks(root), [])
})

test("corrupt important task files surface an error instead of becoming an empty list", async () => {
  const { root, files } = folderFixture()
  await writeImportantTasks(root, [task])
  files.set("progreso/importantes.json", new Blob(['{"version":1,"tasks":[{}]}']))
  await assert.rejects(readImportantTasks(root), /formato válido/)
})

test("topic board associations survive storage and older tasks remain readable", async () => {
  const { root } = folderFixture()
  await writeImportantTasks(root, [task])
  assert.equal((await readImportantTasks(root))[0].topicBoardIds, undefined)
  const linked = { ...task, topicBoardIds: ["board-one"] }
  await writeImportantTasks(root, [linked])
  assert.deepEqual(await readImportantTasks(root), [linked])
})

test("deadline progress uses calendar days and caps elapsed progress", () => {
  assert.deepEqual(importantTaskProgress(task, new Date(2026, 9, 17, 23)), { total: 10, remaining: 3, elapsed: 7, percentage: 70 })
  assert.equal(importantTaskProgress(task, new Date(2026, 9, 22)).percentage, 100)
  assert.equal(importantTaskProgress(task, new Date(2026, 9, 9)).percentage, 0)
})

test("timeline aliases persist independently of the original name and can be removed", async () => {
  const { root, files } = folderFixture()
  await writeImportantTasks(root, [{ ...task, alias: "P1" }])
  assert.equal((await readImportantTasks(root))[0].alias, "P1")
  assert.equal((await readImportantTasks(root))[0].text, "Parcial")
  await writeImportantTasks(root, [{ ...task, alias: undefined }])
  assert.equal((await readImportantTasks(root))[0].alias, undefined)
  files.set("progreso/importantes.json", new Blob([JSON.stringify({ version: 1, tasks: [{ ...task, alias: 123 }] })]))
  await assert.rejects(readImportantTasks(root), /formato válido/)
})
