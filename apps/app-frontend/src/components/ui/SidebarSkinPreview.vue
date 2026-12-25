<script setup lang="ts">
import { SkinPreviewRenderer } from '@aperion/ui'
import { invoke } from '@tauri-apps/api/core'
import { onMounted, onUnmounted, ref } from 'vue'

import {
	type Cape,
	get_available_capes,
	get_available_skins,
	get_normalized_skin_texture,
	type Skin,
} from '@/helpers/skins'

// Shows the skin that is currently equipped (with its cape). The model can
// be dragged to rotate; there is nothing else to interact with.
const texture = ref('')
const variant = ref<Skin['variant']>('CLASSIC')
const capeTexture = ref<string | undefined>(undefined)
let loadId = 0

type Cosmetic = { type: string; texture: string; model: string }
const cosmetics = ref<Cosmetic[]>([])

function cosmeticFile(url: string) {
	return invoke<string>('plugin:aperion-ingame|aperion_cosmetics_texture', { url })
}

// Equipped Aperion cosmetics. The cape replaces the Mojang cape, like in game.
async function aperionCosmetics(): Promise<{ cape?: string; models: Cosmetic[] }> {
	const models: Cosmetic[] = []
	let cape: string | undefined
	try {
		const me = await invoke<{
			owned: { id: string; type: string; preview_url: string; model_url?: string }[]
			equipped: Record<string, string> | null
		}>('plugin:aperion-ingame|aperion_cosmetics_me', { instance: null })
		for (const item of me.owned.filter((i) => me.equipped?.[i.type] === i.id)) {
			try {
				const texture = await cosmeticFile(item.preview_url)
				if (item.type === 'cape') {
					cape = texture
					continue
				}
				const url = item.model_url ?? item.preview_url.replace(/\.png.*$/, '.model.json')
				const data = await cosmeticFile(url)
				const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
				models.push({ type: item.type, texture, model: new TextDecoder().decode(bytes) })
			} catch (error) {
				console.warn('Cosmetic not available:', item.id, error)
			}
		}
	} catch (error) {
		console.warn('Aperion cosmetics not available:', error)
	}
	return { cape, models }
}

async function refresh() {
	const ticket = ++loadId
	try {
		const [skins, capes, own] = await Promise.all([
			get_available_skins(),
			get_available_capes().catch(() => [] as Cape[]),
			aperionCosmetics(),
		])
		const equipped = (skins ?? []).find((skin) => skin.is_equipped)
		if (!equipped) {
			if (ticket === loadId) texture.value = ''
			return
		}

		let normalized = ''
		try {
			normalized = await get_normalized_skin_texture(equipped)
		} catch {
			normalized = equipped.texture.startsWith('data:image/') ? equipped.texture : ''
		}

		const cape =
			(equipped.cape_id && capes.find((c) => c.id === equipped.cape_id)) ||
			capes.find((c) => c.is_equipped)

		// A newer refresh (for example after an account switch) wins.
		if (ticket !== loadId) return
		texture.value = normalized
		variant.value = equipped.variant
		capeTexture.value = own.cape ?? cape?.texture
		cosmetics.value = own.models
	} catch {
		// Offline or not signed in: keep showing whatever was there before.
	}
}

onMounted(() => {
	window.addEventListener('aperion-cosmetics-changed', refresh)
	refresh()
})
onUnmounted(() => window.removeEventListener('aperion-cosmetics-changed', refresh))
defineExpose({ refresh })
</script>
<template>
	<div class="flex h-full min-h-0 w-full items-center justify-center">
		<SkinPreviewRenderer
			v-if="texture"
			:texture-src="texture"
			:cape-src="capeTexture"
			:cosmetics="cosmetics"
			:variant="variant"
			:initial-rotation="Math.PI / 8"
			class="h-full w-full"
		/>
	</div>
</template>
