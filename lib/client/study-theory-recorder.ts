'use client'
import type { TheoryTake } from '../study-theory'
import type { TheoryStorage } from './study-theory-storage'

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start(): void; stop(): void; abort(): void
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition }

/** One recorder per node/take; every recognition instance owns an isolated result index set. */
export class TheoryRecorder {
  take: TheoryTake | null = null
  chunks: Blob[] = []
  recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private recognition: Recognition | null = null
  private recognitionEnd: (() => void) | null = null
  private speechStop: Promise<void> | null = null
  private stoppingRecognition = false
  private interim = ''
  private writes: Promise<void> = Promise.resolve()
  private writeError: unknown = null
  private starting = false
  private disposed = false
  private lifecycle = 0
  private checkpointTimer: ReturnType<typeof setInterval> | undefined
  paused = false
  constructor(private storage: TheoryStorage, private changed: () => void, private failed: (message: string) => void) {}
  private touch() { if (this.take) this.take.updatedAt = new Date().toISOString(); this.changed() }
  private checkpoint() {
    if (!this.take) return
    const take = { ...this.take }, chunks = [...this.chunks]
    this.writes = this.writes.then(() => this.storage.draft(take, chunks)).catch(error => {
      this.writeError = error; this.fail('No se pudo guardar la grabación. Conservá esta ventana abierta y reintentá el guardado.')
    })
  }
  private fail(message: string) {
    if (this.take) this.take.transcriptionComplete = false
    if (this.recorder?.state === 'recording') this.recorder.pause()
    this.paused = true
    void this.stopSpeech()
    this.failed(message); this.changed()
  }
  async start(nodeId: string) {
    if (this.starting) return
    if (this.recorder?.state !== undefined && this.recorder.state !== 'inactive') throw new Error('Terminá la toma actual antes de iniciar otra.')
    const speechWindow = window as SpeechWindow
    if (!(speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition)) throw new Error('Este navegador no admite reconocimiento de voz. Usá Chrome o Edge.')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') throw new Error('Este navegador no permite grabar audio.')
    this.starting = true
    const lifecycle = this.lifecycle
    try {
      await this.storage.check()
      await this.storage.recover(nodeId)
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (this.disposed || lifecycle !== this.lifecycle) { stream.getTracks().forEach(t => t.stop()); throw new Error('Se cerró la práctica.') }
      this.stream = stream
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/mp4'].find(m => MediaRecorder.isTypeSupported(m))
      const recorder = new MediaRecorder(this.stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64000 })
      this.recorder = recorder; this.chunks = []; this.paused = false; this.writeError = null
      const now = new Date().toISOString()
      this.take = { version: 1, id: crypto.randomUUID(), nodeId, state: 'draft', mimeType: recorder.mimeType || mimeType || 'audio/webm', chunks: [], transcript: '', transcriptionComplete: true, createdAt: now, updatedAt: now }
      recorder.ondataavailable = event => { if (event.data.size) { this.chunks.push(event.data); this.checkpoint() } }
      recorder.onerror = () => this.fail('Se interrumpió la grabación. Reintentá la toma.')
      recorder.start(5000)
      if (document.hidden) { this.paused = true; recorder.pause() }
      else this.startSpeech()
      this.checkpoint()
      this.checkpointTimer = setInterval(() => this.checkpoint(), 5000)
      this.touch()
    } catch (error) { this.release(); throw error }
    finally { this.starting = false }
  }
  private startSpeech() {
    const speechWindow = window as SpeechWindow, Constructor = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition
    if (!Constructor || !this.take) return
    const recognition = new Constructor(), processed = new Set<number>(), take = this.take
    this.recognition = recognition; this.stoppingRecognition = false; this.interim = ''
    recognition.lang = 'es-AR'; recognition.continuous = true; recognition.interimResults = true
    recognition.onresult = event => {
      if (this.recognition !== recognition || this.take !== take) return
      const interim: string[] = []
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i], text = result[0]?.transcript?.trim()
        if (!text) continue
        if (!result.isFinal) interim.push(text)
        else if (!processed.has(i)) { processed.add(i); take.transcript = [take.transcript, text].filter(Boolean).join(' ') }
      }
      this.interim = interim.join(' '); this.touch()
    }
    recognition.onerror = event => {
      if (this.recognition !== recognition || event.error === 'no-speech' || event.error === 'aborted') return
      this.fail(event.error === 'not-allowed' ? 'Permití el acceso al micrófono y reintentá.' : 'Se interrumpió la transcripción. La toma quedó pausada; podés reintentar.')
    }
    recognition.onend = () => {
      if (this.recognition !== recognition) return
      this.flushInterim(take)
      this.recognition = null
      this.recognitionEnd?.(); this.recognitionEnd = null
      if (!this.stoppingRecognition && !this.paused && this.recorder?.state === 'recording') {
        try { this.startSpeech() } catch { this.fail('No se pudo continuar la transcripción. Reintentá.') }
      }
    }
    recognition.start()
  }
  private flushInterim(take: TheoryTake) {
    if (this.interim) { take.transcript = [take.transcript, this.interim].filter(Boolean).join(' '); take.transcriptionComplete = false; this.interim = '' }
  }
  private stopSpeech(): Promise<void> {
    if (this.speechStop) return this.speechStop
    const stop = this.endSpeech()
    this.speechStop = stop
    return stop.finally(() => { this.speechStop = null })
  }
  private async endSpeech() {
    const recognition = this.recognition, take = this.take
    if (!recognition) return
    this.stoppingRecognition = true
    await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 1500)
      this.recognitionEnd = () => { clearTimeout(timer); resolve() }
      try { recognition.stop() } catch { clearTimeout(timer); resolve() }
    })
    if (take) this.flushInterim(take)
    if (this.recognition === recognition) this.recognition = null
    recognition.onresult = null; recognition.onend = null; recognition.onerror = null
    try { recognition.abort() } catch { /* already ended */ }
    this.recognitionEnd = null
  }
  async pause() {
    this.paused = true
    const speech = this.stopSpeech()
    if (this.recorder?.state === 'recording') { this.recorder.pause(); await this.snapshot() }
    await speech; this.touch(); this.checkpoint(); await this.writes
    if (this.writeError) throw this.writeError
  }
  async resume() {
    if (!this.recorder || this.recorder.state === 'inactive') return
    await this.storage.check()
    this.paused = false
    try { this.startSpeech(); this.recorder.resume(); this.touch() }
    catch (error) { this.fail('No se pudo reanudar el dictado. Reintentá.'); throw error }
  }
  private async snapshot() {
    const recorder = this.recorder
    if (!recorder || recorder.state === 'inactive') return
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { recorder.removeEventListener('dataavailable', done); reject(new Error('No se pudo recuperar el audio grabado.')) }, 3000)
      const done = () => { clearTimeout(timer); resolve() }
      recorder.addEventListener('dataavailable', done, { once: true }); recorder.requestData()
    })
  }
  async finish(state: 'draft' | 'confirmed') {
    this.paused = true; clearInterval(this.checkpointTimer)
    const recorder = this.recorder
    if (recorder && recorder.state !== 'inactive') {
      if (recorder.state === 'recording') recorder.pause()
      await this.stopSpeech()
      await new Promise<void>(resolve => { recorder.addEventListener('stop', () => resolve(), { once: true }); recorder.stop() })
    }
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null
    await this.writes
    if (this.take) {
      this.take.state = state; this.take.updatedAt = new Date().toISOString()
      await this.storage.finish({ ...this.take }, [...this.chunks])
      this.writeError = null
    }
    this.touch()
  }
  async preview() {
    if (this.recorder && this.recorder.state !== 'inactive') await this.pause()
    return this.chunks.length ? new Blob(this.chunks, { type: this.take?.mimeType }) : this.take ? this.storage.audio(this.take.nodeId) : null
  }
  private release() {
    clearInterval(this.checkpointTimer)
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop()
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null
  }
  async dispose() { this.disposed = true; this.lifecycle++; try { if (this.take) await this.finish(this.take.state) } finally { this.release(); await this.stopSpeech() } }
}
