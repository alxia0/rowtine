<script setup>
// Liste des fournisseurs (sous-onglet de Dépenses) : nom + nombre d'éléments liés, un appui
// ouvre la fiche. Volontairement simple : aucune recherche, aucun tri à choisir (ordre alphabétique).
import { onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import { useSuppliersStore } from '@/stores/suppliers'

const { t } = useI18n()
const router = useRouter()
const store = useSuppliersStore()
const usage = ref({})

async function refreshUsage() {
  usage.value = await store.usageAll()
}
onMounted(async () => {
  if (!store.loaded) await store.load()
  await refreshUsage()
})
watch(() => store.suppliers, refreshUsage)

function usageText(id) {
  const u = usage.value[id] || { yarns: 0, tools: 0 }
  const parts = []
  if (u.yarns) parts.push(t('suppliers.usageYarns', { n: u.yarns }, u.yarns))
  if (u.tools) parts.push(t('suppliers.usageTools', { n: u.tools }, u.tools))
  return parts.length ? parts.join(' · ') : t('suppliers.usageNone')
}
function open(id) {
  router.push({ name: 'supplier-edit', params: { id } })
}
</script>

<template>
  <section class="sup" data-test="supplier-list">
    <template v-if="store.suppliers.length">
      <ul class="sup__list">
        <li v-for="s in store.suppliers" :key="s.id">
          <button type="button" class="sup__row" :data-test="`supplier-row-${s.id}`" @click="open(s.id)">
            <span class="sup__main">
              <span class="sup__name">{{ s.name }}</span>
              <span class="sup__usage">{{ usageText(s.id) }}</span>
            </span>
            <AppIcon name="chevronRight" :size="16" />
          </button>
        </li>
      </ul>
    </template>
    <div v-else-if="store.loaded" class="sup__empty" data-test="supplier-empty">
      <p class="sup__empty-text">{{ t('suppliers.emptyText') }}</p>
      <p class="sup__empty-hint">{{ t('suppliers.emptyHint') }}</p>
    </div>
    <button type="button" class="btn btn--primary sup__add" data-test="supplier-add" @click="router.push({ name: 'supplier-new' })">
      <AppIcon name="plus" :size="17" /> {{ t('suppliers.add') }}
    </button>
  </section>
</template>

<style scoped>
.sup__list { list-style: none; margin: 0 0 var(--sp-4); padding: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
.sup__row {
  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3);
  text-align: left; background: var(--tile); border: 1px solid var(--line); border-radius: var(--r-lg, 14px);
  box-shadow: var(--clay-sm); padding: 12px 14px; color: var(--ink);
}
.sup__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.sup__name { font-weight: 600; overflow-wrap: anywhere; }
.sup__usage { font-size: 12.5px; color: var(--ink-55); }
.sup__empty { text-align: center; padding: var(--sp-5) var(--sp-3); }
.sup__empty-text { margin: 0 0 var(--sp-2); font-weight: 600; }
.sup__empty-hint { margin: 0 auto var(--sp-4); max-width: 34ch; font-size: 13.5px; color: var(--ink-55); }
.sup__add { width: 100%; }
</style>
