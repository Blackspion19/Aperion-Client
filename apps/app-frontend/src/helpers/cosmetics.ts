import { invoke } from '@tauri-apps/api/core'

export type CosmeticItem = { id: string; type: string; preview_url: string; model_url?: string }

type Source = { type: string; texture: string; model: string }

const cache = new Map<string, Promise<Source>>()

function file(url: string) {
	return invoke<string>('plugin:aperion-ingame|aperion_cosmetics_texture', { url })
}

async function load(item: CosmeticItem): Promise<Source> {
	const texture = await file(item.preview_url)
	let model = ''
	try {
		const data = await file(item.model_url ?? item.preview_url.replace(/\.png.*$/, '.model.json'))
		const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0))
		model = new TextDecoder().decode(bytes)
	} catch (error) {
		// Capes only have a model file if they are animated.
		if (item.type !== 'cape') throw error
	}
	return { type: item.type, texture, model }
}

export function cosmeticSource(item: CosmeticItem): Promise<Source> {
	const key = `${item.id} ${item.preview_url}`
	let result = cache.get(key)
	if (!result) {
		result = load(item)
		cache.set(key, result)
		result.catch(() => cache.delete(key))
	}
	return result
}
