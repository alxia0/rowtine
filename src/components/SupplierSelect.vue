<script setup>
// Sélecteur de fournisseur partagé (formulaires de laine et d'outil). Même mécanique que la
// marque de laine : « Aucun », les fournisseurs par nom, « Autre… » qui ouvre un champ libre.
// Ce composant n'écrit jamais dans la base : le parent résout la saisie libre à
// l'enregistrement (resolveSupplierChoice).
import { ref, computed, watch, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSuppliersStore } from '@/stores/suppliers'

const props = defineProps({
  supplierId: { type: Number, default: null },
  supplierName: { type: String, default: '' },
  id: { type: String, default: 'supplier-select' },
})
const emit = defineEmits(['update:supplierId', 'update:supplierName'])
const { t } = useI18n()
const store = useSuppliersStore()

onMounted(() => {
  if (!store.loaded) store.load()
})

const known = computed(() => (props.supplierId == null ? null : store.suppliers.find((s) => s.id === props.supplierId) || null))
// Fiche liée à un fournisseur disparu : on affiche le nom mémorisé, sans erreur.
const orphan = computed(() => props.supplierId != null && !known.value && store.loaded)

// « Autre… » reste ouvert une fois choisi, même si le champ est vidé en cours de saisie.
const otherOpen = ref(false)
watch(
  () => props.supplierId == null && props.supplierName.trim() !== '',
  (typed) => { if (typed) otherOpen.value = true },
  { immediate: true },
)
const showOther = computed(() => otherOpen.value)

const selectValue = computed({
  get: () => (showOther.value ? '__other__' : known.value ? String(known.value.id) : ''),
  set: (v) => {
    if (v === '__other__') {
      otherOpen.value = true
      emit('update:supplierId', null)
      emit('update:supplierName', '')
    } else if (v === '') {
      otherOpen.value = false
      emit('update:supplierId', null)
      emit('update:supplierName', '')
    } else {
      otherOpen.value = false
      const s = store.suppliers.find((x) => String(x.id) === v)
      emit('update:supplierId', s ? s.id : null)
      emit('update:supplierName', s ? s.name : '')
    }
  },
})
</script>

<template>
  <div class="supplier-select">
    <select :id="id" v-model="selectValue" class="input">
      <option value="">{{ t('supplierSelect.none') }}</option>
      <option v-for="s in store.suppliers" :key="s.id" :value="String(s.id)">{{ s.name }}</option>
      <option value="__other__">{{ t('supplierSelect.other') }}</option>
    </select>
    <p v-if="orphan && supplierName" class="supplier-select__orphan mt2" data-test="supplier-orphan">{{ supplierName }}</p>
    <input
      v-if="showOther"
      :value="supplierName"
      class="input mt2"
      data-test="supplier-custom"
      :aria-label="t('supplierSelect.custom')"
      :placeholder="t('supplierSelect.custom')"
      @input="emit('update:supplierName', $event.target.value)"
    />
  </div>
</template>
