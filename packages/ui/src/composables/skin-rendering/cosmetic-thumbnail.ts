// Animated menu tiles: every cosmetic on the player model, all drawn by one WebGL context.
import { ClassicPlayerModel, SlimPlayerModel } from '@aperion/assets'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import { type AperionCosmetic, attachAperionCosmetics } from './aperion-cosmetics'

export type CosmeticPreviewOptions = {
	cosmetic: AperionCosmetic
	skin?: string
	slim?: boolean
}

const SIZE = 256
const models = new Map<string, Promise<THREE.Object3D>>()
const tiles = new Set<(ms: number) => void>()
let renderer: THREE.WebGLRenderer | undefined
let frame = 0
let last = 0

function tick(ms: number) {
	frame = tiles.size ? requestAnimationFrame(tick) : 0
	// 30 fps are plenty for thumbnails.
	if (ms - last < 33) return
	last = ms
	for (const draw of tiles) draw(ms)
}

async function playerModel(slim: boolean) {
	const url = slim ? SlimPlayerModel : ClassicPlayerModel
	let model = models.get(url)
	if (!model) {
		model = new GLTFLoader().loadAsync(url).then((gltf) => gltf.scene)
		models.set(url, model)
		model.catch(() => models.delete(url))
	}
	return (await model).clone(true)
}

async function pixelTexture(src: string) {
	const texture = await new THREE.TextureLoader().loadAsync(src)
	texture.flipY = false
	texture.colorSpace = THREE.SRGBColorSpace
	texture.magFilter = texture.minFilter = THREE.NearestFilter
	return texture
}

/** Draws into `canvas` until the returned function is called. */
export async function mountCosmeticPreview(
	canvas: HTMLCanvasElement,
	{ cosmetic, skin, slim = false }: CosmeticPreviewOptions,
): Promise<() => void> {
	const player = await playerModel(slim)
	const skinTexture = skin ? await pixelTexture(skin) : null
	const skinMaterial = new THREE.MeshLambertMaterial({
		map: skinTexture,
		color: skinTexture ? 0xffffff : 0x8a8a8a,
		alphaTest: 0.1,
		side: THREE.DoubleSide,
	})
	const capeNode = player.getObjectByName('Cape')
	player.traverse((o) => {
		if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = skinMaterial
	})
	if (capeNode) capeNode.visible = false

	let capeMaterial: THREE.MeshLambertMaterial | undefined
	let detach = () => {}
	let animateCape: ((ms: number) => void) | undefined
	if (cosmetic.type === 'cape') {
		const texture = await pixelTexture(cosmetic.texture)
		capeMaterial = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.1, side: THREE.DoubleSide })
		let config: { frames?: number; frame_ticks?: number } = {}
		try {
			config = JSON.parse(cosmetic.model || '{}').cape ?? {}
		} catch {
			// No animation settings: a still cape.
		}
		// Animated capes stack their frames vertically.
		const frames = Math.max(1, Math.min(64, config.frames ?? 1))
		const frameMs = 50 * Math.max(1, config.frame_ticks ?? 4)
		texture.repeat.y = 1 / frames
		animateCape = (ms) => (texture.offset.y = (Math.floor(ms / frameMs) % frames) / frames)
		if (capeNode) {
			capeNode.visible = true
			capeNode.traverse((o) => {
				if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = capeMaterial!
			})
		}
	} else {
		detach = attachAperionCosmetics(player, [cosmetic])
	}

	const hat = cosmetic.type === 'hat'
	const scene = new THREE.Scene()
	const light = new THREE.DirectionalLight(0xffffff, 1.2)
	// The model faces +z after loading: hats are seen from the front, capes and wings from behind.
	const view = hat ? new THREE.Vector3(0.6, 0.35, 1) : new THREE.Vector3(0.35, 0.15, -1)
	light.position.copy(view).add(new THREE.Vector3(-0.3, 1, 0))
	scene.add(player, light, new THREE.AmbientLight(0xffffff, 2))

	// Frame the part of the player that wears the cosmetic.
	scene.updateMatrixWorld(true)
	const target = (cosmetic.type !== 'cape' && player.getObjectByName(hat ? 'Head' : 'Body')) || player
	const box = new THREE.Box3().setFromObject(target)
	const sphere = box.getBoundingSphere(new THREE.Sphere())
	const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, sphere.radius * 10)
	camera.position.copy(view.normalize().multiplyScalar(sphere.radius * 4)).add(sphere.center)
	camera.lookAt(sphere.center)
	camera.updateMatrixWorld()
	let half = 0
	for (const x of [box.min.x, box.max.x])
		for (const y of [box.min.y, box.max.y])
			for (const z of [box.min.z, box.max.z]) {
				const p = new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse)
				half = Math.max(half, Math.abs(p.x), Math.abs(p.y))
			}
	camera.left = camera.bottom = -half * 1.1
	camera.right = camera.top = half * 1.1
	camera.updateProjectionMatrix()

	canvas.width = canvas.height = SIZE
	const context = canvas.getContext('2d')!
	const draw = (ms: number) => {
		if (!renderer) {
			renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
			renderer.setSize(SIZE, SIZE, false)
		}
		animateCape?.(ms)
		renderer.render(scene, camera)
		context.clearRect(0, 0, SIZE, SIZE)
		context.drawImage(renderer.domElement, 0, 0)
	}
	// Only tiles on screen are animated.
	const observer = new IntersectionObserver((entries) => {
		if (entries[entries.length - 1].isIntersecting) {
			tiles.add(draw)
			if (!frame) frame = requestAnimationFrame(tick)
		} else {
			tiles.delete(draw)
		}
	})
	draw(performance.now())
	observer.observe(canvas)

	return () => {
		observer.disconnect()
		tiles.delete(draw)
		detach()
		skinTexture?.dispose()
		skinMaterial.dispose()
		capeMaterial?.map?.dispose()
		capeMaterial?.dispose()
	}
}
