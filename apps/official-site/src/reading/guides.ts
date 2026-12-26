import { chinese } from './zh'
import { english } from './en'

export type Section = [heading: string, paragraph: string]
export type Guide = {
  title: string
  lead: string
  caption: string
  steps: string[]
  sections: Section[]
}

export const topics = [
  { id: 'docx', label: 'DOCX', sample: 'docx', doc: 'format-fidelity' },
  { id: 'xlsx', label: 'XLSX', sample: 'xlsx', doc: 'formats' },
  { id: 'pptx', label: 'PPTX', sample: 'pptx', doc: 'browser-office-preview' },
  { id: 'pdf', label: 'PDF', sample: 'pdf', doc: 'usage' },
  { id: 'ofd', label: 'OFD', sample: 'ofd', doc: 'formats' },
  { id: 'cad', label: 'DWG / DXF', sample: 'dwg', doc: 'browser-cad-preview' },
  { id: '3d', label: 'GLB / glTF', sample: 'glb', doc: 'formats' },
  { id: 'archives', label: 'ZIP', sample: 'zip', doc: 'formats' },
  { id: 'local-preview', label: 'File API', sample: 'pdf', doc: 'distribution' },
  { id: 'faq', label: 'FAQ', sample: 'docx', doc: 'faq' }
] as const

export type GuideId = (typeof topics)[number]['id']
export const guides = { zh: chinese, en: english }
export const guidePath = (id: GuideId) => id === 'faq' ? 'faq/' : 'guides/' + id + '/'
