import { NextResponse } from 'next/server'
import { query } from '../../../lib/db'
import getSessionFromRequest from '../../../lib/session'
import { logAudit } from '../../../lib/audit'

export async function GET(req: Request) {
  try {
    const session = await getSessionFromRequest(req)
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const url = new URL(req.url)
    const category = url.searchParams.get('category')
    const validCategories = ['HR', 'Manager', 'Cashier']

    if (category && !validCategories.includes(category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }
    if (session.role !== 'Admin' && (!category || category !== 'Cashier')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const params: any[] = []
    const where: string[] = []

    if (session.restaurant && session.restaurant !== 'Both') {
      where.push(`(e.restaurant = $${params.length + 1} OR e.restaurant = 'Both')`)
      params.push(session.restaurant)
    }

    let result: any
    try {
      const categoryWhere = category ? `e.category = $${params.length + 1}` : null
      const categoryParams = category ? [...params, category] : params
      const queryWhere = [...where]
      if (categoryWhere) queryWhere.push(categoryWhere)

      let sql = `SELECT e.*, creator.name AS created_by_name, creator.role AS created_by_role
                 FROM expenses e
                 LEFT JOIN users creator ON creator.user_id = e.created_by`
      if (queryWhere.length) sql += ` WHERE ${queryWhere.join(' AND ')}`
      sql += ' ORDER BY e.created_at DESC'
      result = await query(sql, categoryParams)
    } catch (err: any) {
      let sql = 'SELECT * FROM expenses e'
      const fallbackParams: any[] = []
      const fallbackWhere: string[] = []
      if (session.restaurant && session.restaurant !== 'Both') {
        fallbackWhere.push(`(e.restaurant = $${fallbackParams.length + 1} OR e.restaurant = 'Both')`)
        fallbackParams.push(session.restaurant)
      }
      if (where.length) sql += ` WHERE ${fallbackWhere.join(' AND ')}`
      sql += ' ORDER BY e.created_at DESC'
      result = await query(sql, fallbackParams)
    }

    let expenses = result.rows.map((r: any) => ({
      id: String(r.expense_id),
      expense: r.name,
      amount: Number(r.amount),
      restaurant: r.restaurant || 'Both',
      category: r.category || 'Cashier',
      createdAt: r.created_at,
      createdBy: r.created_by_name || '—',
      createdByRole: r.created_by_role || '—',
    }))

    if (category) {
      expenses = expenses.filter((expense: any) => (expense.category || 'Cashier') === category)
    }

    const totals: Record<string, number> = { HR: 0, Manager: 0, Cashier: 0 }
    for (const expense of expenses) {
      const key = expense.category === 'HR' || expense.category === 'Manager' ? expense.category : 'Cashier'
      totals[key] += expense.amount
    }

    return NextResponse.json({
      expenses,
      totals,
      total: expenses.reduce((sum: number, row: { amount: number }) => sum + row.amount, 0),
      generatedBy: { name: session.name || '—', role: session.role || '—' },
    })
  } catch (err) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const session = await getSessionFromRequest(req)
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await req.json()
    const { expense, amount, restaurant, category } = body
    if (!expense || amount == null) return NextResponse.json({ error: 'Missing fields' }, { status: 400 })
    if (!restaurant) return NextResponse.json({ error: 'Restaurant is required' }, { status: 400 })

    const categoryValue = category || 'Cashier'
    if (!['HR', 'Manager', 'Cashier'].includes(categoryValue)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 })
    }
    if (session.role !== 'Admin' && categoryValue !== 'Cashier') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const parsedAmount = Number(amount)
    if (Number.isNaN(parsedAmount) || parsedAmount < 0) {
      return NextResponse.json({ error: 'Invalid expense amount' }, { status: 400 })
    }

    const restaurantValue = restaurant || 'Lakay Ago'
    let result: any
    try {
      result = await query(
        'INSERT INTO expenses (name, amount, restaurant, category, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *',
        [expense, parsedAmount, restaurantValue, categoryValue, session.user_id]
      )
    } catch {
      try {
        result = await query(
          'INSERT INTO expenses (name, amount, restaurant, category) VALUES ($1, $2, $3, $4) RETURNING *',
          [expense, parsedAmount, restaurantValue, categoryValue]
        )
      } catch {
        try {
          result = await query(
            'INSERT INTO expenses (name, amount, restaurant, created_by) VALUES ($1, $2, $3, $4) RETURNING *',
            [expense, parsedAmount, restaurantValue, session.user_id]
          )
        } catch {
          result = await query(
            'INSERT INTO expenses (name, amount, restaurant) VALUES ($1, $2, $3) RETURNING *',
            [expense, parsedAmount, restaurantValue]
          )
        }
      }
    }
    const created = result.rows[0]

    await logAudit({ user_id: session.user_id, restaurant: restaurantValue, action: 'create_expense', table_name: 'expenses', record_id: String(created.expense_id), new_data: created })

    const expenseRecord = {
      id: String(created.expense_id),
      expense: created.name,
      amount: Number(created.amount),
      restaurant: created.restaurant || restaurantValue,
      category: created.category || categoryValue,
      createdAt: created.created_at,
      createdBy: session.name || '—',
      createdByRole: session.role || '—',
    }
    return NextResponse.json({ expense: expenseRecord })
  } catch (err) {
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}