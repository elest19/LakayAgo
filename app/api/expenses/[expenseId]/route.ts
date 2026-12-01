import { NextResponse } from 'next/server'
import { query } from '../../../../lib/db'
import getSessionFromRequest from '../../../../lib/session'
import { logAudit } from '../../../../lib/audit'

const serializeExpense = (row: any) => ({
  id: String(row.expense_id),
  expense: row.name,
  amount: Number(row.amount),
  restaurant: row.restaurant || 'Lakay Ago',
  category: row.category || 'Cashier',
  createdAt: row.created_at,
  createdBy: row.created_by_name || '—',
  createdByRole: row.created_by_role || '—',
})

const isRestaurantAllowed = (session: any, restaurant: string) => {
  return session.role === 'Admin' || !session.restaurant || session.restaurant === 'Both' || restaurant === 'Both' || restaurant === session.restaurant
}

export async function GET(req: Request, { params }: { params: any }) {
  try {
    const session = await getSessionFromRequest(req)
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { expenseId } = await params
    const { rows } = await query(`SELECT e.*, creator.name AS created_by_name, creator.role AS created_by_role
     FROM expenses e LEFT JOIN users creator ON creator.user_id = e.created_by
     WHERE e.expense_id = $1 LIMIT 1`, [expenseId])
    const row = rows[0]
    if (!row) return NextResponse.json({ error: 'Expense not found' }, { status: 404 })

    if (!isRestaurantAllowed(session, row.restaurant)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (session.role !== 'Admin' && (row.category || 'Cashier') !== 'Cashier') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    return NextResponse.json({ expense: serializeExpense(row) })
  } catch (err) {
    console.error('GET /api/expenses/[expenseId] failed', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function PUT(req: Request, { params }: { params: any }) {
  try {
    const session = await getSessionFromRequest(req)
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { expenseId } = await params
    const body = await req.json()
    const { expense, amount, restaurant, category } = body

    if (!expense && amount == null && !restaurant && !category) {
      return NextResponse.json({ error: 'No updates provided' }, { status: 400 })
    }

    const existingResult = await query(`SELECT e.*, creator.name AS created_by_name, creator.role AS created_by_role
      FROM expenses e LEFT JOIN users creator ON creator.user_id = e.created_by
      WHERE e.expense_id = $1 LIMIT 1`, [expenseId])
    const existing = existingResult.rows[0]
    if (!existing) return NextResponse.json({ error: 'Expense not found' }, { status: 404 })

    if (!isRestaurantAllowed(session, existing.restaurant)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (session.role !== 'Admin' && (existing.category || 'Cashier') !== 'Cashier') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const updates: Record<string, any> = {}
    if (expense != null) updates.name = String(expense).trim()
    if (amount != null) {
      const parsed = Number(amount)
      if (Number.isNaN(parsed) || parsed < 0) {
        return NextResponse.json({ error: 'Invalid expense amount' }, { status: 400 })
      }
      updates.amount = parsed
    }
    if (restaurant != null) {
      const value = String(restaurant).trim()
      if (!value) return NextResponse.json({ error: 'Restaurant is required' }, { status: 400 })
      updates.restaurant = value
    }
    if (category != null) {
      const value = String(category).trim()
      if (!['HR', 'Manager', 'Cashier'].includes(value)) {
        return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
      }
      if (session.role !== 'Admin' && value !== 'Cashier') {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      updates.category = value
    }

    if (!Object.keys(updates).length) {
      return NextResponse.json({ error: 'No valid updates provided' }, { status: 400 })
    }

    const assignments: string[] = []
    const values: any[] = []
    let index = 1

    Object.entries(updates).forEach(([key, value]) => {
      assignments.push(`${key} = $${index}`)
      values.push(value)
      index += 1
    })

    values.push(expenseId)
    const result = await query(`UPDATE expenses SET ${assignments.join(', ')} WHERE expense_id = $${index} RETURNING *`, values)
    const updated = result.rows[0]
    const updatedLookup = await query(`SELECT e.*, creator.name AS created_by_name, creator.role AS created_by_role
      FROM expenses e LEFT JOIN users creator ON creator.user_id = e.created_by
      WHERE e.expense_id = $1 LIMIT 1`, [expenseId])
    const updatedWithCreator = updatedLookup.rows[0] || updated

    await logAudit({
      user_id: session.user_id,
      restaurant: updated.restaurant || existing.restaurant,
      action: 'update_expense',
      table_name: 'expenses',
      record_id: String(expenseId),
      old_data: existing,
      new_data: updated,
    })

    return NextResponse.json({ expense: serializeExpense(updatedWithCreator) })
  } catch (err) {
    console.error('PUT /api/expenses/[expenseId] failed', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function DELETE(req: Request, { params }: { params: any }) {
  try {
    const session = await getSessionFromRequest(req)
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { expenseId } = await params
    const existingResult = await query(`SELECT e.*, creator.name AS created_by_name, creator.role AS created_by_role
      FROM expenses e LEFT JOIN users creator ON creator.user_id = e.created_by
      WHERE e.expense_id = $1 LIMIT 1`, [expenseId])
    const existing = existingResult.rows[0]
    if (!existing) return NextResponse.json({ error: 'Expense not found' }, { status: 404 })

    if (!isRestaurantAllowed(session, existing.restaurant)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (session.role !== 'Admin' && (existing.category || 'Cashier') !== 'Cashier') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const deletedResult = await query('DELETE FROM expenses WHERE expense_id = $1 RETURNING *', [expenseId])
    const deleted = deletedResult.rows[0]
    const deletedWithCreator = { ...deleted, created_by_name: existing.created_by_name, created_by_role: existing.created_by_role }

    await logAudit({
      user_id: session.user_id,
      restaurant: existing.restaurant,
      action: 'delete_expense',
      table_name: 'expenses',
      record_id: String(expenseId),
      old_data: existing,
      new_data: null,
    })

    return NextResponse.json({ ok: true, expense: serializeExpense(deletedWithCreator) })
  } catch (err) {
    console.error('DELETE /api/expenses/[expenseId] failed', err)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
