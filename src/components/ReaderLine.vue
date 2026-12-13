<script setup>
// Une ligne d'instruction du lecteur : rend le texte en jetons (sans v-html) —
// chiffres multi-tailles filtrés selon la taille, abréviations cliquables (tooltip).
import { computed } from 'vue'
import { tokenizeLine, countText } from '@/utils/reader'
import { boldTitleOf } from '@/utils/note-title'

const props = defineProps({
  line: { type: Object, required: true },
  sizeIndex: { type: Number, default: null },
  abbrKeys: { type: Array, default: () => [] },
})
const emit = defineEmits(['abbr'])

// Note `**Titre**` (titre sauvé par l'import) : gras sans astérisques, voie normale sinon.
const boldTitle = computed(() => (props.line.note ? boldTitleOf(props.line.t) : null))
const tokens = computed(() => tokenizeLine(props.line.t, props.line.c || [], props.abbrKeys))
function onAbbr(e, key) {
  emit('abbr', { key, rect: e.target.getBoundingClientRect() })
}
</script>

<template>
  <component :is="line.note ? 'em' : 'span'" class="rl" :class="{ 'rl--note': line.note }">
    <strong v-if="boldTitle" class="rl-title">{{ boldTitle }}</strong>
    <template v-else>
      <template v-for="(tk, i) in tokens" :key="i">
        <span
          v-if="tk.type === 'count'"
          class="rl-num"
          :class="sizeIndex == null ? 'rl-num--all' : 'rl-num--picked'"
          >{{ countText(tk.values, props.sizeIndex) }}</span
        >
        <button v-else-if="tk.type === 'abbr'" type="button" class="rl-abbr" @click="onAbbr($event, tk.key)">{{ tk.text }}</button>
        <template v-else>{{ tk.text }}</template>
      </template>
    </template>
  </component>
</template>

<style scoped>
.rl--note {
  font-size: 13.5px;
  color: var(--ink-70);
  font-style: italic;
}
.rl-title {
  font-weight: 700;
  font-style: normal;
}
.rl-num {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.rl-num--all {
  color: var(--ink-55);
  /* aperçu multi-tailles : autoriser le retour à la ligne pour ne pas déborder de l'écran */
  overflow-wrap: anywhere;
}
.rl-num--picked {
  display: inline-block;
  /* pastille valeur unique : ne pas couper */
  white-space: nowrap;
  background: var(--sage-tile-bg);
  color: var(--sage-deep);
  border: 1px solid var(--sage-tile-line);
  border-radius: 8px;
  padding: 0 7px;
  line-height: 1.35;
}
/* l'abréviation est un bouton pour l'accessibilité, mais rendu comme du texte souligné */
.rl-abbr {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: help;
  border-bottom: 1.5px dotted var(--ink-40);
  text-underline-offset: 3px;
}
.rl-abbr:active {
  color: var(--brand-deep);
}
</style>
