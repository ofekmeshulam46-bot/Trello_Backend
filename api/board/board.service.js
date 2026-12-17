import { ObjectId } from 'mongodb'

import { logger } from '../../services/logger.service.js'
import { makeId } from '../../services/util.service.js'
import { dbService } from '../../services/db.service.js'
import { asyncLocalStorage } from '../../services/als.service.js'

const PAGE_SIZE = 3

export const boardService = {
	remove,
	query,
	getById,
	add,
	update,
	addBoardMsg,
	removeBoardMsg,
}

async function query(filterBy = { txt: '' }) {
	try {
		const criteria = _buildCriteria(filterBy)
		const sort = _buildSort(filterBy)

		const collection = await dbService.getCollection('board')
		var boardCursor = await collection.find(criteria, { sort })

		// if (filterBy.pageIdx !== undefined) {
		// 	boardCursor.skip(filterBy.pageIdx * PAGE_SIZE).limit(PAGE_SIZE)
		// }

		const boards = boardCursor.toArray()
		return boards
	} catch (err) {
		logger.error('cannot find boards', err)
		throw err
	}
}

async function getById(boardId) {
	try {
		const criteria = {
			_id: ObjectId.createFromHexString(boardId)
		}

		const collection = await dbService.getCollection('board')
		const board = await collection.findOne(criteria)

		if (!board) throw new Error('Board not found')

		board.createdAt = board._id.getTimestamp()

		return await _cleanBoardMembers(board)

	} catch (err) {
		logger.error(`while finding board ${boardId}`, err)
		throw err
	}
}

async function remove(boardId) {
	// const { loggedinUser } = asyncLocalStorage.getStore()
	// const { _id: ownerId, isAdmin } = loggedinUser

	try {
		const criteria = {
			_id: ObjectId.createFromHexString(boardId),
		}
		// if (!isAdmin) criteria['owner._id'] = ownerId

		const collection = await dbService.getCollection('board')
		const res = await collection.deleteOne(criteria)

		if (res.deletedCount === 0) throw ('Not your board')

		return boardId
	} catch (err) {
		logger.error(`cannot remove board ${boardId}`, err)
		throw err
	}
}

async function add(board) {
	try {
		const collection = await dbService.getCollection('board')
		await collection.insertOne(board)

		return board
	} catch (err) {
		logger.error('cannot insert board', err)
		throw err
	}
}

async function update(board) {
	const { _id, activity, activities, ...boardToSave } = board

	try {
		const criteria = { _id: ObjectId.createFromHexString(_id) }
		const collection = await dbService.getCollection('board')


		const updateFields = { $set: boardToSave }

		if (activity) {
			updateFields.$push = {
				activities: {
					$each: [activity],
					$position: 0
				}
			}
		}


		await collection.updateOne(criteria, updateFields)

		const savedBoard = await collection.findOne(criteria)
		if (!savedBoard) throw new Error('Board not found')

		return await _cleanBoardMembers(savedBoard)
	} catch (err) {
		logger.error(`cannot update board ${board._id}`, err)
		throw err
	}
}

async function addBoardMsg(boardId, msg) {
	try {
		const criteria = { _id: ObjectId.createFromHexString(boardId) }
		msg.id = makeId()

		const collection = await dbService.getCollection('board')
		await collection.updateOne(criteria, { $push: { msgs: msg } })

		return msg
	} catch (err) {
		logger.error(`cannot add board msg ${boardId}`, err)
		throw err
	}
}

async function removeBoardMsg(boardId, msgId) {
	try {
		const criteria = { _id: ObjectId.createFromHexString(boardId) }

		const collection = await dbService.getCollection('board')
		await collection.updateOne(criteria, { $pull: { msgs: { id: msgId } } })

		return msgId
	} catch (err) {
		logger.error(`cannot remove board msg ${boardId}`, err)
		throw err
	}
}

function _buildCriteria(filterBy) {
	const criteria = {}
	// const criteria = {
	// 	text: { $regex: filterBy.txt, $options: 'i' },
	// 	speed: { $gte: filterBy.minSpeed },
	// }

	return criteria
}

function _buildSort(filterBy) {
	if (!filterBy.sortField) return {}
	return { [filterBy.sortField]: filterBy.sortDir }
}

async function _cleanBoardMembers(board) {
	if (!board) return board

	const members = board.members || []

	const memberIds = [...new Set(
		members
			.map(member => String(member._id || ''))
			.filter(id => ObjectId.isValid(id))
	)]

	const userCollection = await dbService.getCollection('user')

	const existingUsers = await userCollection.find(
		{
			_id: {
				$in: memberIds.map(id => new ObjectId(id))
			}
		},
		{
			projection: {
				_id: 1
			}
		}
	).toArray()

	const existingUserIds = new Set(
		existingUsers.map(user => String(user._id))
	)

	board.members = members.filter(member =>
		existingUserIds.has(String(member._id))
	)

	board.groups = (board.groups || []).map(group => ({
		...group,
		tasks: (group.tasks || []).map(task => ({
			...task,
			memberIds: (task.memberIds || []).filter(id =>
				existingUserIds.has(String(id))
			)
		}))
	}))

	return board
}