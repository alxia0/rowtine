<script setup>
// Fiche fournisseur : création, modification, suppression. Hors menu principal : on y arrive
// depuis le sous-onglet « Fournisseurs » de Dépenses, et le retour y ramène (`?onglet=fournisseurs`).
import { computed, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import AppHeader from '@/components/AppHeader.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useSuppliersStore } from '@/stores/suppliers'
import { useSnackbarStore } from '@/stores/snackbar'
import { useSmartBack } from '@/composables/useSmartBack'
import { emptySupplier } from '@/utils/supplier-name'
import { websiteHref, phoneHref, emailHref, addressHref } from '@/utils/supplier-links'

const { t, locale } = useI18n()
const route = useRoute()
const store = useSuppliersStore()
const snackbar = useSnackbarStore()
// Retour : l'écran d'où l'on vient, sinon l'onglet Fournisseurs de Dépenses.
const goBack = useSmartBack({ name: 'expenses', query: { onglet: 'fournisseurs' } })

const isEdit = computed(() => route.params.id != null)
const form = reactive(emptySupplier())
const missing = ref(false) // fiche introuvable (supprimée entre-temps)
const error = ref('')
const saving = ref(false)
const confirmOpen = ref(false)
const usage = ref({ yarns: 0, tools: 0, trashed: 0 })

onMounted(async () => {
  if (!store.loaded) await store.load()
  if (!isEdit.value) return
  const current = store.suppliers.find((s) => String(s.id) === String(route.params.id))
  if (!current) {
    missing.value = true
    return
  }
  Object.assign(form, emptySupplier(), {
    name: current.name, address: current.address, phone: current.phone,
    website: current.website, email: current.email, notes: current.notes,
  })
  usage.value = await store.usage(current.id)
})

const links = computed(() => ({
  website: websiteHref(form.website),
  address: addressHref(form.address),
  phone: phoneHref(form.phone),
  email: emailHref(form.email),
}))

async function save() {
  if (saving.value) return
  error.value = ''
  if (!form.name.trim()) {
    error.value = t('suppliers.nameRequired')
    return
  }
  saving.value = true
  try {
    const data = {
      address: form.address.trim(), phone: form.phone.trim(), website: form.website.trim(),
      email: form.email.trim(), notes: form.notes,
    }
    if (isEdit.value) {
      const id = Number(route.params.id)
      // Le nom passe par `rename` : refus d'un doublon, et propagation aux laines et outils liés.
      const res = await store.rename(id, form.name)
      if (!res.ok) {
        error.value = t('suppliers.taken')
        return
      }
      await store.update(id, data)
    } else {
      const clash = store.findByName(form.name)
      if (clash) {
        error.value = t('suppliers.taken')
        return
      }
      await store.add({ ...data, name: form.name })
    }
    snackbar.show(t('suppliers.saved'))
    goBack()
  } finally {
    saving.value = false
  }
}

const detachedItems = computed(() => {
  const parts = []
  if (usage.value.yarns) parts.push(t('suppliers.usageYarns', { n: usage.value.yarns }, usage.value.yarns))
  if (usage.value.tools) parts.push(t('suppliers.usageTools', { n: usage.value.tools }, usage.value.tools))
  if (usage.value.trashed) parts.push(t('suppliers.usageTrashed', { n: usage.value.trashed }, usage.value.trashed))
  return new Intl.ListFormat(locale.value, { style: 'long', type: 'conjunction' }).format(parts)
})
const detachedTotal = computed(() => usage.value.yarns + usage.value.tools + usage.value.trashed)
const deleteMessage = computed(() => (
  detachedTotal.value
    ? t('suppliers.deleteMessage', { items: detachedItems.value }, detachedTotal.value)
    : t('suppliers.deleteMessageNone')
))

async function confirmDelete() {
  confirmOpen.value = false
  await store.remove(route.params.id)
  snackbar.show(t('suppliers.deleted'))
  goBack()
}
</script>

<template>
<div>
  <AppHeader :title="isEdit ? t('suppliers.editTitle') : t('suppliers.newTitle')" back />
  <main class="screen">
    <div class="card addform">
      <label class="field-label" for="supplier-name">{{ t('suppliers.name') }}</label>
      <input id="supplier-name" v-model="form.name" class="input" type="text" autocomplete="off" />
      <p v-if="error" class="addform__error" role="alert" data-test="supplier-error">{{ error }}</p>

      <label class="field-label mt2" for="supplier-address">{{ t('suppliers.address') }}</label>
      <textarea id="supplier-address" v-model="form.address" class="input" rows="2" autocomplete="street-address"></textarea>
      <a v-if="links.address" class="sup-link" data-test="supplier-address-link" :href="links.address" target="_blank" rel="noopener noreferrer">{{ t('suppliers.openAddress') }}</a>

      <label class="field-label mt2" for="supplier-phone">{{ t('suppliers.phone') }}</label>
      <input id="supplier-phone" v-model="form.phone" class="input" type="tel" autocomplete="off" />
      <a v-if="links.phone" class="sup-link" data-test="supplier-phone-link" :href="links.phone">{{ t('suppliers.call') }}</a>

      <label class="field-label mt2" for="supplier-website">{{ t('suppliers.website') }}</label>
      <input id="supplier-website" v-model="form.website" class="input" type="url" inputmode="url" autocomplete="off" autocapitalize="off" />
      <a v-if="links.website" class="sup-link" data-test="supplier-website-link" :href="links.website" target="_blank" rel="noopener noreferrer">{{ t('suppliers.openWebsite') }}</a>

      <label class="field-label mt2" for="supplier-email">{{ t('suppliers.email') }}</label>
      <input id="supplier-email" v-model="form.email" class="input" type="email" autocomplete="off" autocapitalize="off" />
      <a v-if="links.email" class="sup-link" data-test="supplier-email-link" :href="links.email">{{ t('suppliers.writeTo') }}</a>

      <label class="field-label mt2" for="supplier-notes">{{ t('suppliers.notes') }}</label>
      <textarea id="supplier-notes" v-model="form.notes" class="input" rows="3"></textarea>

      <div class="addform__actions">
        <button class="btn" type="button" data-test="supplier-cancel" @click="goBack()">{{ t('common.cancel') }}</button>
        <button class="btn btn--primary" type="button" data-test="supplier-save" :disabled="saving || missing" @click="save">{{ t('common.save') }}</button>
      </div>
      <button v-if="isEdit && !missing" class="btn btn--block sup-delete mt2" type="button" data-test="supplier-delete" @click="confirmOpen = true">{{ t('common.delete') }}</button>
    </div>
  </main>
  <ConfirmDialog
    :open="confirmOpen"
    :title="t('suppliers.deleteTitle')"
    :message="deleteMessage"
    :confirm-label="t('common.delete')"
    :cancel-label="t('common.cancel')"
    danger
    @confirm="confirmDelete"
    @cancel="confirmOpen = false"
  />
</div>
</template>

<style scoped>
.sup-link { display: inline-block; margin-top: var(--sp-2); font-size: 13.5px; font-weight: 600; color: var(--brand, inherit); }
.addform__actions { display: flex; gap: var(--sp-3); margin-top: var(--sp-3); }
.addform__actions .btn { flex: 1; }
.sup-delete { color: var(--danger, inherit); margin-top: var(--sp-3); }
.addform__error { margin: var(--sp-2) 0 0; font-size: 13px; color: var(--danger, inherit); }
</style>
