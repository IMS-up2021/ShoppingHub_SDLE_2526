import axios from 'axios'
import { getLocalDb, getLocalUserById, getFirstLocalUser } from '@/db/localDb'
import { getLists, getSharedLists } from '@/services/listsService'
import { getItems } from '@/services/itemsService'

export async function getServerUser() {
	const token = localStorage.getItem('token')
	if (!token) throw new Error('No auth token')
	const res = await axios.get(`${import.meta.env.VITE_API_URL}/api/me`, {
		headers: { Authorization: `Bearer ${token}` }
	})
	const user = res.data?.user ?? res.data
	if (user?.id) localStorage.setItem('user_id', user.id)
	return user
}

export async function getLocalUserData() {
	const db = await getLocalDb()
	const userId = localStorage.getItem('user_id')
	if (!userId) throw new Error('No local user_id set')

	// 1) shopping_lists owned by user
	const ownedListsStmt = db.prepare('SELECT * FROM shopping_lists WHERE owner_id = ?')
	ownedListsStmt.bind([userId])
	const ownedLists: any[] = []
	while (ownedListsStmt.step()) ownedLists.push(ownedListsStmt.getAsObject())
	ownedListsStmt.free()

	// 2) list_users rows for user
	let listUserRows: any[] = []
	try {
		const luStmt = db.prepare('SELECT * FROM list_users WHERE user_id = ?')
		luStmt.bind([userId])
		while (luStmt.step()) listUserRows.push(luStmt.getAsObject())
		luStmt.free()
	} catch (e) {
		listUserRows = []
	}

	// 3) shopping_lists where list_id is in list_users
	const sharedListIds = new Set(listUserRows.map((r) => r.list_id))
	const sharedLists: any[] = []
	if (sharedListIds.size > 0) {
		const placeholders = Array.from(sharedListIds).map(() => '?').join(',')
		const slStmt = db.prepare(`SELECT * FROM shopping_lists WHERE id IN (${placeholders})`)
		slStmt.bind(Array.from(sharedListIds))
		while (slStmt.step()) sharedLists.push(slStmt.getAsObject())
		slStmt.free()
	}

	// union unique lists (owned + shared)
	const allListsMap = new Map<string, any>()
	for (const l of ownedLists) allListsMap.set(l.id, l)
	for (const l of sharedLists) allListsMap.set(l.id, l)
	const allLists = Array.from(allListsMap.values())

	// 4) all items from all shopping_lists
	const allItems: any[] = []
	if (allLists.length > 0) {
		const placeholders = allLists.map(() => '?').join(',')
		const itStmt = db.prepare(`SELECT * FROM items WHERE list_id IN (${placeholders})`)
		itStmt.bind(allLists.map((l) => l.id))
		while (itStmt.step()) allItems.push(itStmt.getAsObject())
		itStmt.free()
	}

	return {
		userId,
		ownedLists,
		sharedLists,
		allLists,
		allItems,
	}
}

export async function getServerUserData() {
	const user = await getServerUser()
	const userId = user?.id
	if (!userId) throw new Error('No server user id')

	const ownedLists: any[] = await getLists(userId)
	const sharedLists: any[] = await getSharedLists()
	const targetLists = [...ownedLists, ...sharedLists]
	const allItems = (
		await Promise.all(targetLists.map((l: any) => getItems(l.id)))
	).flat()


	return {
		userId,
		ownedLists,
		sharedLists,
		allLists: targetLists,
		allItems,
	}
}
