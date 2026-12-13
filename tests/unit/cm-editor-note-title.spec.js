// @vitest-environment jsdom
// « Corriger le patron » : une note `> **Chart-E**` (titre sauvé par l'import, Creamohne
// p5 à p7) s'affiche en gras sans astérisques ; le document garde ses astérisques.
import { describe, it, expect } from 'vitest'
import { createCmEditor } from '@/components/cm/cm-editor'

function mount(value) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  return { host, editor: createCmEditor(host, { value }) }
}

describe('note titre en gras dans l’éditeur', () => {
  const doc = '## Dos\n\n> **Chart-E**\n\n> *k1, p1*\n'

  it('masque les astérisques et met le titre en gras', () => {
    const { editor, host } = mount(doc)
    const lines = [...editor.view.contentDOM.querySelectorAll('.cm-line.md-note')]
    expect(lines[0].textContent).toBe('Chart-E')
    expect(lines[0].querySelector('.md-note-title').textContent).toBe('Chart-E')
    host.remove()
  })
  it('laisse une autre note inchangée', () => {
    const { editor, host } = mount(doc)
    const lines = [...editor.view.contentDOM.querySelectorAll('.cm-line.md-note')]
    expect(lines[1].textContent).toBe('*k1, p1*')
    expect(lines[1].querySelector('.md-note-title')).toBeNull()
    host.remove()
  })
  it('le document garde les astérisques', () => {
    const { editor, host } = mount(doc)
    expect(editor.view.state.doc.toString()).toContain('> **Chart-E**')
    host.remove()
  })
})
