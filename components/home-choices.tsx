'use client'

import { useEffect, useRef } from 'react'
import styles from '@/app/home.module.css'
import { loadWorkspaceHandle, queryWorkspacePermission, verifyWorkspaceRoot } from '@/lib/local-workspace-client'
import { readLastStudyLocation } from '@/lib/study-location'
import { isNativeReadOnly } from '@/lib/native-workspace'

export function HomeChoices() {
  const stayHome = useRef(false)
  useEffect(() => {
    if (isNativeReadOnly()) return
    // Explicitly returning Home must remain possible even with a saved study session.
    try {
      if (sessionStorage.getItem('study-show-home-once') === '1') { sessionStorage.removeItem('study-show-home-once'); stayHome.current = true }
    } catch { /* The folder still remembers the session. */ }
    if (stayHome.current) return
    let active = true
    void (async () => {
      const root = await loadWorkspaceHandle()
      if (!root || await queryWorkspacePermission(root) !== 'granted') return null
      await verifyWorkspaceRoot(root)
      return readLastStudyLocation(root)
    })().then(last => {
      if (active && last && last.key !== 'study') location.replace(last.path)
    }).catch(() => {})
    return () => { active = false }
  }, [])
  return <nav className={styles.choices} aria-label="Elegir aplicación">
    <a className={styles.choice} href="/pizarra/" aria-label="Abrir Pizarra"><img src="/pizarra-home.svg" alt="Pizarra" /></a>
    <a className={styles.choice} href="/estudio" aria-label="Abrir organizador de estudio"><img src="/icon.svg" alt="Organizador de estudio" /></a>
  </nav>
}
