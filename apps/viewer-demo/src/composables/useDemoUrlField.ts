import { computed, ref, watch, type Ref } from 'vue'
import { normalizeDemoUrl } from './useDemoSamples'

export function useDemoUrlField(url: Readonly<Ref<string>>, openPreview: (target: string) => void) {
  const urlDraft = ref(url.value)
  const urlFieldInvalid = ref(false)
  const parsedUrlDraft = computed(() => {
    const target = urlDraft.value.trim()
    if (!target) return null
    try {
      const entered = new URL(target, document.baseURI)
      const resolved = new URL(normalizeDemoUrl(target), document.baseURI)
      return { entered, resolved }
    } catch {
      return null
    }
  })
  const resolvedUrlDraft = computed(() => {
    const urls = parsedUrlDraft.value
    return urls && urls.entered.href !== urls.resolved.href ? urls.resolved.href : ''
  })

  watch(urlDraft, () => { urlFieldInvalid.value = false }, { flush: 'sync' })
  watch(url, value => { urlDraft.value = value }, { flush: 'sync' })

  function submitUrlDraft(event: SubmitEvent) {
    urlFieldInvalid.value = !parsedUrlDraft.value
    if (urlFieldInvalid.value) {
      const form = event.currentTarget as HTMLFormElement
      form.querySelector<HTMLInputElement>('input')?.focus()
      return
    }
    const target = urlDraft.value.trim()
    urlDraft.value = target
    // Retain the source as typed; the existing open flow owns normalization.
    openPreview(target)
  }

  return { urlDraft, urlFieldInvalid, resolvedUrlDraft, submitUrlDraft }
}
