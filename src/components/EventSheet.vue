<script setup>
// Feuille d'ajout, de modification et de suppression d'un événement du calendrier (voyage,
// déménagement...). Idiome de ToolPickerSheet.vue : feuille du bas, voile, Échap, bouton Fermer,
// focus piégé dans la carte et rendu au déclencheur. Le parent la monte en `v-if` : le
// montage/démontage tient lieu d'ouverture/fermeture (useDialogFocusReturn sans ref).
// `event` : l'événement à modifier, ou null pour une création. `initialDay` : jour pré-rempli
// (début ET fin) d'une création lancée depuis une case. Rien n'est écrit tant que le formulaire
// est invalide (validateEvent, la même règle que le store). Le sélecteur de date est le champ
// natif `type="date"`, comme ProjectEditView.vue.
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useI18n } from 'vue-i18n'
import AppIcon from '@/components/AppIcon.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import { useEventsStore } from '@/stores/events'
import { emptyEvent, validateEvent } from '@/utils/events'
import { MIN_YEAR } from '@/utils/stats-grid'
import { trapTabFocus, useDialogFocusReturn } from '@/composables/useFocusTrap'

const props = defineProps({
  event: { type: Object, default: null },
  initialDay: { type: String, default: '' },
})
const emit = defineEmits(['saved', 'deleted', 'close'])
const { t } = useI18n()
const store = useEventsStore()
const isEdit = computed(() => !!props.event)

useDialogFocusReturn()

const form = reactive(
  props.event
    ? { title: String(props.event.title ?? ''), note: String(props.event.note ?? ''), startDay: props.event.startDay, endDay: props.event.endDay }
    : emptyEvent(props.initialDay || undefined),
)
// Journée seule par défaut ; une période existante rouvre l'interrupteur.
const isPeriod = ref(form.endDay !== form.startDay)
const touched = ref(false)
const failed = ref(false)
const gone = ref(false)
const busy = ref(false)
const confirming = ref(false)
const titleInput = ref(null)

// Même plage d'années que celle des statistiques (isPlausibleDay) : le sélecteur natif la fait respecter.
const maxYear = new Date().getFullYear() + 1
const dateMin = `${MIN_YEAR}-01-01`
const dateMax = `${maxYear}-12-31`

// En journée seule, la fin suit toujours le début.
function setStart(v) {
  form.startDay = v
  if (!isPeriod.value) form.endDay = v
}
function setPeriod(on) {
  isPeriod.value = on
  if (!on) form.endDay = form.startDay
}

const check = computed(() => validateEvent({ ...form, endDay: isPeriod.value ? form.endDay : form.startDay }))
// Le titre vide n'est signalé qu'une fois le champ touché (pas de reproche à l'ouverture) ;
// les dates se jugent tout de suite.
const reason = computed(() => (check.value.ok || (check.value.reason === 'title' && !touched.value) ? null : check.value.reason))
const errorText = computed(() => (reason.value ? t(`events.errors.${reason.value}`, { year: maxYear }) : ''))
// La date de fin ou de début fautive porte l'erreur à côté de SON champ.
const titleError = computed(() => (reason.value === 'title' ? errorText.value : ''))
const startBad = computed(() => !validateEvent({ title: 'x', startDay: form.startDay, endDay: form.startDay }).ok)
const startError = computed(() => (reason.value === 'day' && startBad.value ? errorText.value : ''))
const endError = computed(() => {
  if (!isPeriod.value) return ''
  if (reason.value === 'order' || (reason.value === 'day' && !startBad.value)) return errorText.value
  return ''
})

async function save() {
  touched.value = true
  if (!check.value.ok || busy.value) return
  busy.value = true
  failed.value = false
  gone.value = false
  const data = {
    title: form.title.trim(),
    note: form.note.trim(),
    startDay: form.startDay,
    endDay: isPeriod.value ? form.endDay : form.startDay,
  }
  try {
    // `update` rend false quand l'événement a disparu : on ne ferme pas, on le dit.
    if (isEdit.value && (await store.update(props.event.id, data)) === false) {
      gone.value = true
      return
    }
    if (!isEdit.value) await store.add(data)
    emit('saved')
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}
async function remove() {
  confirming.value = false
  busy.value = true
  try {
    await store.remove(props.event.id)
    emit('deleted')
  } catch {
    failed.value = true
  } finally {
    busy.value = false
  }
}

// Échap ferme la feuille, sauf si la confirmation de suppression est ouverte (c'est elle qui le reçoit).
function onKey(e) {
  if (e.key === 'Escape' && !confirming.value) emit('close')
}
onMounted(() => {
  document.addEventListener('keydown', onKey)
  titleInput.value?.focus()
})
onBeforeUnmount(() => document.removeEventListener('keydown', onKey))
</script>

<template>
  <div class="evs" data-test="event-sheet">
    <div class="evs__scrim" @click="emit('close')"></div>
    <div class="evs__card" role="dialog" aria-modal="true" aria-labelledby="evs-title" @keydown="trapTabFocus">
      <header class="evs__head">
        <h2 id="evs-title" class="evs__title">{{ isEdit ? t('events.editTitle') : t('events.addTitle') }}</h2>
        <button class="evs__close" type="button" :aria-label="t('common.close')" data-test="event-close" @click="emit('close')">
          <AppIcon name="close" :size="18" />
        </button>
      </header>

      <form class="evs__body" novalidate @submit.prevent="save">
        <label class="field-label" for="evs-title-input">{{ t('events.titleLabel') }}</label>
        <input
          id="evs-title-input"
          ref="titleInput"
          v-model="form.title"
          class="input"
          :class="{ 'input--err': titleError }"
          type="text"
          maxlength="120"
          autocomplete="off"
          :aria-invalid="titleError ? 'true' : 'false'"
          :aria-describedby="titleError ? 'evs-title-err' : undefined"
          data-test="event-title"
          @input="touched = true"
          @blur="touched = true"
        />
        <p v-if="titleError" id="evs-title-err" class="evs__err" role="alert" data-test="event-error-title">{{ titleError }}</p>

        <label class="field-label evs__mt" for="evs-note">{{ t('events.noteLabel') }}</label>
        <textarea id="evs-note" v-model="form.note" class="input evs__note" rows="3" maxlength="500" data-test="event-note"></textarea>

        <label class="evs__switch evs__mt">
          <input type="checkbox" :checked="isPeriod" data-test="event-period" @change="setPeriod($event.target.checked)" />
          <span>{{ t('events.period') }}</span>
        </label>

        <div class="evs__dates evs__mt">
          <div class="evs__date">
            <label class="field-label" for="evs-start">{{ isPeriod ? t('events.startLabel') : t('events.dateLabel') }}</label>
            <input
              id="evs-start"
              :value="form.startDay"
              class="input"
              :class="{ 'input--err': startError }"
              type="date"
              :min="dateMin"
              :max="dateMax"
              :aria-invalid="startError ? 'true' : 'false'"
              :aria-describedby="startError ? 'evs-start-err' : undefined"
              data-test="event-start"
              @input="setStart($event.target.value)"
            />
            <p v-if="startError" id="evs-start-err" class="evs__err" role="alert" data-test="event-error-start">{{ startError }}</p>
          </div>
          <div v-if="isPeriod" class="evs__date">
            <label class="field-label" for="evs-end">{{ t('events.endLabel') }}</label>
            <input
              id="evs-end"
              v-model="form.endDay"
              class="input"
              :class="{ 'input--err': endError }"
              type="date"
              :min="dateMin"
              :max="dateMax"
              :aria-invalid="endError ? 'true' : 'false'"
              :aria-describedby="endError ? 'evs-end-err' : undefined"
              data-test="event-end"
            />
            <p v-if="endError" id="evs-end-err" class="evs__err" role="alert" data-test="event-error-end">{{ endError }}</p>
          </div>
        </div>

        <p v-if="gone" class="evs__err evs__mt" role="alert" data-test="event-error-gone">{{ t('events.goneEvent') }}</p>
        <p v-if="failed" class="evs__err evs__mt" role="alert" data-test="event-error-save">{{ t('events.saveFailed') }}</p>

        <div class="evs__actions">
          <button v-if="isEdit" class="btn evs__del" type="button" data-test="event-delete" @click="confirming = true">
            {{ t('events.delete') }}
          </button>
          <button class="btn btn--primary" type="submit" :disabled="!check.ok || busy" data-test="event-save">
            {{ t('common.save') }}
          </button>
        </div>
      </form>
    </div>

    <ConfirmDialog
      :open="confirming"
      :title="t('events.confirmTitle')"
      :message="t('events.confirmMessage', { title: event?.title ?? '' })"
      :confirm-label="t('events.confirmOk')"
      :cancel-label="t('common.cancel')"
      danger
      @confirm="remove"
      @cancel="confirming = false"
    />
  </div>
</template>

<style scoped>
/* Idiome ToolPickerSheet.vue : feuille du bas, voile, carte aux tokens du projet, même rang (80). */
.evs { position: fixed; inset: 0; z-index: 80; display: flex; align-items: flex-end; justify-content: center; }
.evs__scrim { position: absolute; inset: 0; background: rgba(58, 46, 40, 0.42); }
.evs__card {
  position: relative;
  width: 100%;
  max-width: 480px;
  max-height: 88vh;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  border-radius: var(--r-lg) var(--r-lg) 0 0;
  box-shadow: var(--e-3);
  padding: var(--sp-4) max(var(--sp-4), var(--sa-left)) max(var(--sp-4), var(--sa-bottom));
}
.evs__head { display: flex; align-items: center; gap: var(--sp-2); flex-shrink: 0; }
.evs__title { flex: 1; font-family: var(--font-display); font-size: 20px; margin: 0; color: var(--ink); }
.evs__close {
  flex-shrink: 0; width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid var(--line); background: var(--tile); color: var(--ink); border-radius: var(--r-pill);
}
.evs__body { overflow-y: auto; min-height: 0; margin-top: var(--sp-3); }
.evs__mt { margin-top: var(--sp-3); }
.evs__note { resize: vertical; min-height: 72px; }
.evs__switch { display: flex; align-items: center; gap: var(--sp-3); min-height: 44px; font-size: 15px; color: var(--ink); }
.evs__switch input { width: 20px; height: 20px; accent-color: var(--brand); }
.evs__dates { display: flex; gap: var(--sp-3); flex-wrap: wrap; }
.evs__date { flex: 1 1 140px; min-width: 0; }
.evs__err { margin: var(--sp-1) 0 0; font-size: 13px; color: var(--danger); }
.evs__actions { display: flex; gap: var(--sp-3); margin-top: var(--sp-4); }
.evs__actions .btn { flex: 1; min-height: 44px; }
.evs__del { color: var(--danger); }
</style>
