<script setup lang="ts">
import { SparklesIcon } from '@aperion/assets'
import { Combobox } from '@aperion/ui'
import { invoke } from '@tauri-apps/api/core'
import { computed, onMounted, ref, watch } from 'vue'

import CosmeticTile from '@/components/ui/CosmeticTile.vue'
import { list } from '@/helpers/instance'
import { get_available_skins, get_normalized_skin_texture } from '@/helpers/skins'
import { useRootBreadcrumb } from '@/providers/breadcrumbs'

useRootBreadcrumb({
	slot: 'root',
	id: 'cosmetics',
	label: 'Cosmetics',
	to: '/cosmetics',
	visual: { type: 'icon', component: SparklesIcon },
})

type Item = { id: string; name: string; type: string; rarity: string; preview_url: string; source: string }

const items = ref<Item[]>([])
const equipped = ref<Record<string, string>>({})
const tab = ref('all')
const code = ref('')
const message = ref('')
const busy = ref(false)
const instances = ref<{ id: string; name: string }[]>([])
const instance = ref('all')
const instanceId = computed(() => (instance.value === 'all' ? null : instance.value))
const instanceOptions = computed(() => [
	{ value: 'all', label: 'All instances' },
	...instances.value.map((i) => ({ value: i.id, label: i.name })),
])
const custom = ref(false)
const skin = ref<string>()
const slim = ref(false)

async function loadSkin() {
	const current = (await get_available_skins()).find((s) => s.is_equipped)
	if (!current) return
	slim.value = current.variant === 'SLIM'
	skin.value = await get_normalized_skin_texture(current)
}
const tabs = ['all', 'cape', 'wings', 'hat']
const shown = computed(() => items.value.filter((i) => tab.value === 'all' || i.type === tab.value))

async function load() {
	const me = await invoke<{ owned: Item[]; equipped: Record<string, string> | null; custom: boolean }>(
		'plugin:aperion-ingame|aperion_cosmetics_me',
		{ instance: instanceId.value },
	)
	custom.value = me.custom
	items.value = me.owned
	equipped.value = me.equipped ?? {}
}

async function run(action: () => Promise<unknown>, done = '') {
	if (busy.value) return
	busy.value = true
	message.value = ''
	try {
		await action()
		await load()
		message.value = done
		window.dispatchEvent(new Event('aperion-cosmetics-changed'))
	} catch (e) {
		message.value = (e as { message?: string })?.message ?? String(e)
	} finally {
		busy.value = false
	}
}

function toggle(item: Item) {
	const on = equipped.value[item.type] === item.id
	run(() =>
		invoke('plugin:aperion-ingame|aperion_cosmetics_equip', {
			instance: instanceId.value,
			slot: item.type,
			cosmeticId: on ? null : item.id,
		}),
	)
}

function redeem() {
	if (!code.value.trim()) return
	run(async () => {
		await invoke('plugin:aperion-ingame|aperion_cosmetics_redeem', { code: code.value })
		code.value = ''
	}, 'Code redeemed')
}

function reset() {
	run(() => invoke('plugin:aperion-ingame|aperion_cosmetics_reset', { instance: instanceId.value }))
}

watch(instance, () => run(async () => {}))

onMounted(async () => {
	loadSkin().catch((e) => console.warn('Skin not available:', e))
	instances.value = await list().catch(() => [])
	await run(async () => {})
})
</script>

<template>
	<div class="flex flex-col gap-4 p-6">
		<h1 class="m-0 text-2xl font-extrabold text-contrast">Cosmetics</h1>
		<div class="flex flex-wrap items-center gap-2">
			<span class="text-secondary">Settings for</span>
			<Combobox
				v-model="instance"
				class="w-64"
				:options="instanceOptions"
				:disabled="busy"
				:max-height="320"
			/>
			<template v-if="instanceId">
				<span class="text-secondary">{{ custom ? 'Own selection' : 'Same as all instances' }}</span>
				<button v-if="custom" class="cursor-pointer rounded-xl border-0 bg-bg-raised px-3 py-2 text-primary" :disabled="busy" @click="reset">
					Use shared selection
				</button>
			</template>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<button
				v-for="t in tabs"
				:key="t"
				class="cursor-pointer rounded-full border-0 px-4 py-2 font-bold capitalize"
				:class="tab === t ? 'bg-brand text-brand-inverted' : 'bg-bg-raised text-primary'"
				@click="tab = t"
			>
				{{ t }}
			</button>
			<input v-model="code" class="ml-auto rounded-xl border-0 bg-bg-raised px-3 py-2 text-primary" placeholder="ABCD-EFGH-JK23" @keyup.enter="redeem" />
			<button class="cursor-pointer rounded-xl border-0 bg-brand px-4 py-2 font-bold text-brand-inverted" :disabled="busy" @click="redeem">
				Redeem
			</button>
		</div>
		<p v-if="message || busy" class="m-0 text-secondary">{{ busy ? 'Loading…' : message }}</p>
		<p v-if="!busy && !shown.length" class="m-0 text-secondary">No cosmetics here yet.</p>
		<div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-3">
			<button
				v-for="item in shown"
				:key="item.id"
				class="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-solid bg-bg-raised p-3 text-primary"
				:class="equipped[item.type] === item.id ? 'border-brand' : 'border-transparent'"
				:disabled="busy"
				@click="toggle(item)"
			>
				<CosmeticTile :item="item" :skin="skin" :slim="slim" />
				<span class="font-bold text-contrast">{{ item.name }}</span>
				<span class="text-sm capitalize text-secondary">
					{{ equipped[item.type] === item.id ? 'Equipped' : item.rarity }}
				</span>
			</button>
		</div>
	</div>
</template>
