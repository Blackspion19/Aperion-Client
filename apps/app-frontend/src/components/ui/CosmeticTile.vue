<script setup lang="ts">
import { mountCosmeticPreview } from '@aperion/ui'
import { onMounted, onUnmounted, ref, watch } from 'vue'

import { type CosmeticItem, cosmeticSource } from '@/helpers/cosmetics'

const props = defineProps<{ item: CosmeticItem; skin?: string; slim?: boolean }>()
const canvas = ref<HTMLCanvasElement>()
const ready = ref(false)
let stop = () => {}
let ticket = 0

async function show() {
	const mine = ++ticket
	try {
		const cosmetic = await cosmeticSource(props.item)
		if (mine !== ticket || !canvas.value) return
		const next = await mountCosmeticPreview(canvas.value, { cosmetic, skin: props.skin, slim: props.slim })
		// A newer call (skin arrived, tile removed) wins.
		if (mine !== ticket) return next()
		stop()
		stop = next
		ready.value = true
	} catch (error) {
		console.warn('No preview for cosmetic:', props.item.id, error)
	}
}

onMounted(show)
watch(() => [props.skin, props.slim, props.item.preview_url], show)
onUnmounted(() => {
	ticket++
	stop()
})
</script>

<template>
	<div class="flex h-44 w-full items-center justify-center">
		<canvas v-show="ready" ref="canvas" class="h-full w-full object-contain" />
		<img v-if="!ready" :src="item.preview_url" alt="" class="h-full w-full object-contain [image-rendering:pixelated]" />
	</div>
</template>
