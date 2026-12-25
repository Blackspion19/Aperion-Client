// Aperion wings and hats on the preview player. Same math as the Fabric mod: inside `root`
// everything is Minecraft model space (pixels, y down, front -z, player right -x).
import * as THREE from 'three'

export type AperionCosmetic = { type: string; texture: string; model: string }

const RAD = Math.PI / 180
const FACES = ['north', 'south', 'east', 'west', 'up', 'down']
const NORMALS = [[0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]
const AXES: Record<string, THREE.Vector3> = {
	x: new THREE.Vector3(1, 0, 0),
	y: new THREE.Vector3(0, 1, 0),
	z: new THREE.Vector3(0, 0, 1),
}

function corners(face: string, x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): number[][] {
	switch (face) {
		case 'north': return [[x2, y2, z1], [x2, y1, z1], [x1, y1, z1], [x1, y2, z1]]
		case 'south': return [[x1, y2, z2], [x1, y1, z2], [x2, y1, z2], [x2, y2, z2]]
		case 'east': return [[x2, y2, z2], [x2, y1, z2], [x2, y1, z1], [x2, y2, z1]]
		case 'west': return [[x1, y2, z1], [x1, y1, z1], [x1, y1, z2], [x1, y2, z2]]
		case 'up': return [[x1, y2, z1], [x1, y2, z2], [x2, y2, z2], [x2, y2, z1]]
		default: return [[x1, y1, z2], [x1, y1, z1], [x2, y1, z1], [x2, y1, z2]]
	}
}

type Quad = { pos: THREE.Vector3[]; uv: number[][]; normal: THREE.Vector3 }

function quadMesh(quads: Quad[], material: THREE.Material): THREE.Mesh {
	const pos: number[] = []
	const uv: number[] = []
	const normal: number[] = []
	for (const q of quads) {
		for (const i of [0, 1, 2, 0, 2, 3]) {
			pos.push(q.pos[i].x, q.pos[i].y, q.pos[i].z)
			uv.push(q.uv[i][0], q.uv[i][1])
			normal.push(q.normal.x, q.normal.y, q.normal.z)
		}
	}
	const geometry = new THREE.BufferGeometry()
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
	geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
	geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
	return new THREE.Mesh(geometry, material)
}

/** Group that rotates/scales around `pivot`; children keep model coordinates. */
function hinge(parent: THREE.Object3D, pivot: number[]) {
	const outer = new THREE.Group()
	const inner = new THREE.Group()
	outer.position.fromArray(pivot)
	inner.position.fromArray(pivot).negate()
	outer.add(inner)
	parent.add(outer)
	return { outer, inner }
}

type Update = (seconds: number) => void

/** Blockbench "Java Block/Item". */
function javaModel(json: any, wings: boolean, material: THREE.Material, parent: THREE.Object3D): Update | undefined {
	const toModel = (p: number[]) =>
		wings ? new THREE.Vector3(8 - p[0], 12 - p[1], p[2] - 6) : new THREE.Vector3(8 - p[0], 8 - p[1], p[2] - 8)
	const groups: Quad[][] = [[], [], []] // right, left, center
	for (const e of json.elements) {
		const lo = [0, 1, 2].map((i) => Math.min(e.from[i], e.to[i]))
		const hi = [0, 1, 2].map((i) => Math.max(e.from[i], e.to[i]))
		const cx = (lo[0] + hi[0]) / 2
		const group = !wings ? 2 : cx > 8.001 ? 0 : cx < 7.999 ? 1 : 2
		const r = e.rotation
		FACES.forEach((name, f) => {
			const face = e.faces?.[name]
			if (!face) return
			const [u1, v1, u2, v2] = face.uv.map((v: number) => v / 16)
			const uv = [[u1, v1], [u1, v2], [u2, v2], [u2, v1]]
			const k = (((Math.trunc((face.rotation ?? 0) / 90) % 4) + 4) % 4)
			const pos = corners(name, lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]).map((c) => {
				const p = new THREE.Vector3().fromArray(c)
				if (r) {
					const o = new THREE.Vector3().fromArray(r.origin)
					p.sub(o).applyAxisAngle(AXES[r.axis], r.angle * RAD).add(o)
				}
				return toModel(p.toArray())
			})
			const n = new THREE.Vector3().fromArray(NORMALS[f])
			if (r) n.applyAxisAngle(AXES[r.axis], r.angle * RAD)
			n.set(-n.x, -n.y, n.z)
			groups[group].push({ pos, uv: [0, 1, 2, 3].map((i) => uv[(i + k) % 4]), normal: n })
		})
	}
	if (groups[2].length) parent.add(quadMesh(groups[2], material))
	if (!wings) return
	const ap = json.aperion ?? {}
	const pivot = toModel(ap.pivot ?? [9.5, 11, 9.5])
	const sides = [1, -1].map((side, i) => {
		const h = hinge(parent, [side * pivot.x, pivot.y, pivot.z])
		h.outer.rotation.order = 'YZX'
		if (groups[i].length) h.inner.add(quadMesh(groups[i], material))
		return { side, outer: h.outer }
	})
	return (seconds) => {
		const flap = (ap.flap_idle ?? 6) * Math.sin(seconds * 20 * (ap.speed_idle ?? 0.11))
		for (const { side, outer } of sides) outer.rotation.set(0, side * (ap.sweep ?? 0) * RAD, side * flap * RAD)
	}
}

function faceRect(uv: any, face: string, size: number[], mirror: boolean): number[] | null {
	if (!uv) return null
	if (!Array.isArray(uv)) return uv[face] ? [...uv[face].uv, ...(uv[face].uv_size ?? [0, 0])] : null
	const [u, v] = uv
	const [w, h, d] = size
	let east = u
	let west = u + d + w
	if (mirror) [east, west] = [west, east]
	switch (face) {
		case 'north': return [u + d, v + d, w, h]
		case 'south': return [u + 2 * d + w, v + d, w, h]
		case 'east': return [east, v + d, d, h]
		case 'west': return [west, v + d, d, h]
		case 'up': return [u + d, v, w, d]
		default: return [u + d + w, v + d, w, -d]
	}
}

function sample(track: any, t: number): number[] | null {
	if (track === undefined) return null
	const value = (v: any): number[] => {
		if (typeof v === 'number') return [v, v, v]
		return Array.isArray(v) ? v : value(v.post ?? v.pre ?? v.vector)
	}
	if (typeof track === 'number' || Array.isArray(track) || track.vector || track.post || track.pre) return value(track)
	const keys = Object.keys(track).sort((a, b) => Number(a) - Number(b))
	const next = keys.findIndex((k) => Number(k) > t)
	if (next === 0) return value(track[keys[0]])
	if (next < 0) return value(track[keys[keys.length - 1]])
	const a = value(track[keys[next - 1]])
	const b = value(track[keys[next]])
	const k = (t - Number(keys[next - 1])) / Math.max(1e-6, Number(keys[next]) - Number(keys[next - 1]))
	return a.map((v, i) => v + (b[i] - v) * k)
}

/** Blockbench "Bedrock Entity": bones plus the first animation as an endless loop. */
function bedrockModel(json: any, material: THREE.Material, parent: THREE.Object3D): Update {
	const geo = json['minecraft:geometry'][0]
	const tw = geo.description?.texture_width ?? 64
	const th = geo.description?.texture_height ?? 64
	const animation: any = Object.values(json.animations ?? {})[0]
	const bones = new Map<string, any>()
	for (const bone of geo.bones) {
		const p = bone.pivot ?? [0, 0, 0]
		bones.set(bone.name, { bone, pivot: [p[0], 24 - p[1], p[2]], ...hinge(parent, [p[0], 24 - p[1], p[2]]) })
	}
	for (const { bone, pivot, outer, inner } of bones.values()) {
		outer.rotation.order = 'ZYX'
		bones.get(bone.parent)?.inner.add(outer)
		const quads: Quad[] = []
		for (const c of bone.cubes ?? []) {
			const o = c.origin
			const s = c.size
			const g = c.inflate ?? 0
			const rot = c.rotation
				? new THREE.Euler(c.rotation[0] * RAD, c.rotation[1] * RAD, c.rotation[2] * RAD, 'ZYX')
				: null
			const cp = c.pivot ?? [o[0] + s[0] / 2, o[1] + s[1] / 2, o[2] + s[2] / 2]
			const center = new THREE.Vector3(cp[0], 24 - cp[1], cp[2])
			FACES.forEach((name, f) => {
				const r = faceRect(c.uv, name, s, !!c.mirror)
				if (!r) return
				const [u1, v1, u2, v2] = [r[0] / tw, r[1] / th, (r[0] + r[2]) / tw, (r[1] + r[3]) / th]
				const pos = corners(name, -(o[0] + s[0] + g), o[1] - g, o[2] - g, -(o[0] - g), o[1] + s[1] + g, o[2] + s[2] + g).map((p) => {
					const v = new THREE.Vector3(-p[0], 24 - p[1], p[2])
					if (rot) v.sub(center).applyEuler(rot).add(center)
					return v
				})
				const n = new THREE.Vector3(-NORMALS[f][0], -NORMALS[f][1], NORMALS[f][2])
				if (rot) n.applyEuler(rot)
				quads.push({ pos, uv: [[u1, v1], [u1, v2], [u2, v2], [u2, v1]], normal: n })
			})
		}
		if (quads.length) inner.add(quadMesh(quads, material))
		outer.userData.pivot = pivot
	}
	const length = animation?.animation_length || 1
	const update = (seconds: number) => {
		const t = seconds % length
		for (const [name, { bone, pivot, outer }] of bones) {
			const anim = animation?.bones?.[name]
			const rest = bone.rotation ?? [0, 0, 0]
			const r = sample(anim?.rotation, t) ?? [0, 0, 0]
			const p = sample(anim?.position, t) ?? [0, 0, 0]
			outer.rotation.set((rest[0] + r[0]) * RAD, (rest[1] + r[1]) * RAD, (rest[2] + r[2]) * RAD)
			outer.position.set(pivot[0] + p[0], pivot[1] - p[1], pivot[2] + p[2])
			outer.scale.fromArray(sample(anim?.scale, t) ?? [1, 1, 1])
		}
	}
	update(0)
	return update
}

/** Adds the cosmetics to the player model and returns the cleanup function. */
export function attachAperionCosmetics(
	player: THREE.Object3D,
	cosmetics: AperionCosmetic[],
	manager?: THREE.LoadingManager,
): () => void {
	const roots: THREE.Group[] = []
	const updates: Update[] = []
	const disposables: { dispose(): void }[] = []
	for (const cosmetic of cosmetics) {
		const hat = cosmetic.type === 'hat'
		// glTF nodes: Head starts at the neck, Body at the waist (torso top is 0.75 higher).
		const node = player.getObjectByName(hat ? 'Head' : 'Body')
		if (!node) continue
		try {
			const json = JSON.parse(cosmetic.model)
			const texture = new THREE.TextureLoader(manager).load(cosmetic.texture)
			texture.flipY = false
			texture.colorSpace = THREE.SRGBColorSpace
			texture.magFilter = texture.minFilter = THREE.NearestFilter
			// Lambert on purpose: the skin texture is only applied to Standard materials.
			const material = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.1, side: THREE.DoubleSide })
			disposables.push(texture, material)

			const root = new THREE.Group()
			root.position.y = hat ? 0 : 0.75
			root.rotation.z = Math.PI
			root.scale.setScalar(1 / 16)
			roots.push(root)
			node.add(root)

			const bedrock = !!json['minecraft:geometry']
			let holder: THREE.Object3D = root
			if (hat || bedrock) {
				const ap = json.aperion ?? {}
				const [x, y, z] = ap.offset ?? [0, 0, 0]
				const scale = Math.max(0.1, Math.min(4, ap.scale ?? 1))
				holder = new THREE.Group()
				// Hats scale around the middle of the head, wings around the neck.
				holder.position.set(-x, -y + (hat ? (scale - 1) * 4 : 0), z)
				holder.scale.setScalar(scale)
				root.add(holder)
			}
			const update = bedrock
				? bedrockModel(json, material, holder)
				: javaModel(json, !hat, material, holder)
			if (update) updates.push(update)
		} catch (error) {
			console.error('Failed to show cosmetic:', error)
		}
	}
	let frame = 0
	const tick = (ms: number) => {
		for (const update of updates) update(ms / 1000)
		frame = requestAnimationFrame(tick)
	}
	if (updates.length) frame = requestAnimationFrame(tick)
	return () => {
		cancelAnimationFrame(frame)
		for (const root of roots) {
			root.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
			root.removeFromParent()
		}
		for (const d of disposables) d.dispose()
	}
}
