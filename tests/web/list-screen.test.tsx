import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Offer, Snapshot } from '../../src/shared/types'
import { AppDataProvider, CURRENT_STORE_KEY } from '../../src/web/appData'
import { clearLocalSnapshot } from '../../src/web/localStore'
import { ListScreen } from '../../src/web/screens/ListScreen'
import { ProductScreen } from '../../src/web/screens/ProductScreen'

const offer = (fields: Partial<Offer> & Pick<Offer, 'id' | 'productId' | 'storeId'>): Offer => ({
  brand: '',
  packQty: 1,
  packUnit: 'kg',
  priceMode: 'pack',
  priceCents: 100,
  pricePerBaseCents: 100,
  nutrition: null,
  quality: null,
  notes: '',
  updatedAt: '2026-11-01T10:00:00.000Z',
  previousPriceCents: null,
  priceChangedAt: null,
  ...fields,
})

const initial: Snapshot = {
  categories: [],
  stores: [
    { id: 's1', name: 'Pingo Doce' },
    { id: 's2', name: 'Lidl' },
  ],
  products: [
    { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p2', name: 'Leite', kind: 'volume', categoryId: null, emoji: null },
    { id: 'p3', name: 'Ovos', kind: 'count', categoryId: null, emoji: null },
    { id: 'p4', name: 'Maçã', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p5', name: 'Massa', kind: 'weight', categoryId: null, emoji: null },
  ],
  offers: [
    offer({ id: 'o1', productId: 'p1', storeId: 's1', brand: 'Cigala', priceCents: 129, pricePerBaseCents: 129 }),
    offer({ id: 'o2', productId: 'p2', storeId: 's2', brand: 'Mimosa', packUnit: 'l', priceCents: 79, pricePerBaseCents: 79 }),
    offer({ id: 'o5', productId: 'p5', storeId: 's1', brand: 'Milaneza', packQty: 500, packUnit: 'g', priceCents: 100, pricePerBaseCents: 200 }),
  ],
  choices: [
    { productId: 'p1', kind: 'offer', offerId: 'o1' },
    { productId: 'p2', kind: 'cheapest', offerId: null },
    { productId: 'p5', kind: 'offer', offerId: 'o5' },
  ],
  listItems: [
    { id: 'i4', productId: 'p5', qty: 1, bought: true },
    { id: 'i1', productId: 'p1', qty: 2, bought: false },
    { id: 'i2', productId: 'p2', qty: 1, bought: false },
    { id: 'i3', productId: 'p3', qty: 1, bought: false },
  ],
}

type Handler = (method: string, path: string, body: any) => Response | Promise<Response> | undefined

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let server: Snapshot

function fakeApi(method: string, path: string, body: any): Response {
  const id = path.split('/')[3] ?? ''
  if (method === 'POST' && path === '/api/list') {
    const item = { id: 'new1', productId: body.productId, qty: body.qty, bought: false }
    server.listItems = [...server.listItems, item]
    return json(item, 201)
  }
  if (method === 'POST' && path === '/api/list/checkout') {
    if (!server.listItems.some((item) => item.bought)) return json({ error: 'Não há itens comprados.' }, 400)
    server.listItems = server.listItems.filter((item) => !item.bought)
    return json({ ok: true, tripId: 't1', recorded: 1 })
  }
  if (method === 'PATCH' && path.startsWith('/api/list/')) {
    server.listItems = server.listItems.map((item) => (item.id === id ? { ...item, ...body } : item))
    return json(server.listItems.find((item) => item.id === id))
  }
  if (method === 'DELETE' && path.startsWith('/api/list/')) {
    server.listItems = server.listItems.filter((item) => item.id !== id)
    return json({ ok: true })
  }
  return json({ error: `Pedido inesperado: ${method} ${path}` }, 500)
}

function mockFetch(override?: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? 'GET'
    const path = String(input)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (method === 'GET' && path === '/api/snapshot') return json(server)
    return (await override?.(method, path, body)) ?? fakeApi(method, path, body)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const writes = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') !== 'GET')
    .map(([url, init]) => ({
      method: init?.method,
      path: String(url),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }))

function renderList(onOpenProduct: (productId: string) => void = () => {}) {
  const onUnauthorized = vi.fn()
  function Harness() {
    const [snapshot, setSnapshot] = useState(server)
    return (
      <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={setSnapshot} onUnauthorized={onUnauthorized}>
        <ListScreen onOpenProduct={onOpenProduct} />
      </AppDataProvider>
    )
  }
  render(<Harness />)
  return { onUnauthorized }
}

const groupHeadings = () => screen.getAllByRole('region').map((region) => within(region).getByRole('heading').textContent)
const groupRows = (heading: string) =>
  within(screen.getByRole('region', { name: heading })).getAllByRole('listitem').map((row) => row.textContent ?? '')
const checkbox = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const rowOf = (name: string) => checkbox(name).closest('li') as HTMLElement

beforeEach(async () => {
  await clearLocalSnapshot()
  localStorage.clear()
  localStorage.setItem(CURRENT_STORE_KEY, 's1')
  server = structuredClone(initial)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ListScreen: lojas', () => {
  it('a loja atual aparece primeiro e marcada com "(aqui)", e o grupo sem loja fica no fim', () => {
    mockFetch()
    renderList()

    expect(groupHeadings()).toEqual(['Pingo Doce (aqui)', 'Lidl', 'Sem loja definida'])
    expect((screen.getByLabelText('Estou em:') as HTMLSelectElement).value).toBe('s1')
  })

  it('trocar o seletor muda a loja atual, a ordem dos grupos e fica guardado', () => {
    mockFetch()
    renderList()

    fireEvent.change(screen.getByLabelText('Estou em:'), { target: { value: 's2' } })

    expect(groupHeadings()).toEqual(['Lidl (aqui)', 'Pingo Doce', 'Sem loja definida'])
    expect(localStorage.getItem(CURRENT_STORE_KEY)).toBe('s2')
  })

  it('o seletor tem a opção "Nenhuma", que limpa a loja atual', () => {
    mockFetch()
    renderList()

    const select = screen.getByLabelText('Estou em:') as HTMLSelectElement
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Nenhuma', 'Pingo Doce', 'Lidl'])
    fireEvent.change(select, { target: { value: '' } })

    expect(groupHeadings()).toEqual(['Lidl', 'Pingo Doce', 'Sem loja definida'])
    expect(groupHeadings().some((heading) => heading?.includes('(aqui)'))).toBe(false)
    expect(localStorage.getItem(CURRENT_STORE_KEY)).toBeNull()
  })
})

describe('ListScreen: itens', () => {
  it('cada item mostra nome, quantidade, marca, tamanho, preço da embalagem e preço por unidade base', () => {
    mockFetch()
    renderList()

    const arroz = within(rowOf('Arroz'))
    expect(arroz.getByText('2')).toBeTruthy()
    expect(arroz.getByText('Cigala')).toBeTruthy()
    expect(arroz.getByText('1 kg')).toBeTruthy()
    expect(arroz.getByText('1,29 €')).toBeTruthy()
    expect(arroz.getByText('1,29 €/kg')).toBeTruthy()

    const leite = within(rowOf('Leite'))
    expect(leite.getByText('1 L')).toBeTruthy()
    expect(leite.getByText('0,79 €/L')).toBeTruthy()
  })

  it('item sem escolha vai para "Sem loja definida" com o aviso "Escolher oferta" que abre o produto', () => {
    mockFetch()
    const onOpenProduct = vi.fn()
    renderList(onOpenProduct)

    expect(groupRows('Sem loja definida')).toHaveLength(1)
    expect(within(rowOf('Ovos')).getByRole('button', { name: /^Escolher oferta/ })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^Escolher oferta/ })).toHaveLength(1)
    fireEvent.click(within(rowOf('Ovos')).getByRole('button', { name: /^Escolher oferta/ }))

    expect(onOpenProduct).toHaveBeenCalledWith('p3')
  })

  it('os comprados ficam depois dos não comprados dentro do grupo', () => {
    mockFetch()
    renderList()

    const rows = groupRows('Pingo Doce (aqui)')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toContain('Arroz')
    expect(rows[1]).toContain('Massa')
    expect(checkbox('Massa').checked).toBe(true)
    expect(checkbox('Arroz').checked).toBe(false)
  })

  it('marcar como comprado chama PATCH /api/list/:id e o item passa para o fim do grupo', async () => {
    server.listItems = [
      { id: 'i1', productId: 'p1', qty: 2, bought: false },
      { id: 'i4', productId: 'p5', qty: 1, bought: false },
    ]
    const fetchMock = mockFetch()
    renderList()

    fireEvent.click(screen.getByText('Arroz'))

    await waitFor(() => expect(checkbox('Arroz').checked).toBe(true))
    expect(writes(fetchMock)).toEqual([{ method: 'PATCH', path: '/api/list/i1', body: { bought: true } }])
    expect(groupRows('Pingo Doce (aqui)')[0]).toContain('Massa')
  })

  it('o foco fica na caixa do item marcado depois de ele mudar de posição', async () => {
    server.listItems = [
      { id: 'i1', productId: 'p1', qty: 2, bought: false },
      { id: 'i4', productId: 'p5', qty: 1, bought: false },
    ]
    mockFetch()
    renderList()

    checkbox('Arroz').focus()
    fireEvent.click(checkbox('Arroz'))

    await waitFor(() => expect(checkbox('Arroz').checked).toBe(true))
    expect(groupRows('Pingo Doce (aqui)')[0]).toContain('Massa')
    expect(document.activeElement).toBe(checkbox('Arroz'))
  })

  it('o foco também fica na caixa do item desmarcado quando ele volta para cima', async () => {
    server.listItems = [
      { id: 'i4', productId: 'p5', qty: 1, bought: true },
      { id: 'i1', productId: 'p1', qty: 2, bought: false },
    ]
    mockFetch()
    renderList()

    checkbox('Massa').focus()
    fireEvent.click(checkbox('Massa'))

    await waitFor(() => expect(checkbox('Massa').checked).toBe(false))
    expect(groupRows('Pingo Doce (aqui)')[0]).toContain('Massa')
    expect(document.activeElement).toBe(checkbox('Massa'))
  })

  it('desmarcar um comprado grava bought false', async () => {
    const fetchMock = mockFetch()
    renderList()

    fireEvent.click(checkbox('Massa'))

    await waitFor(() => expect(checkbox('Massa').checked).toBe(false))
    expect(writes(fetchMock)).toEqual([{ method: 'PATCH', path: '/api/list/i4', body: { bought: false } }])
  })

  it('os botões + e - alteram a quantidade e o - fica desativado em 1', async () => {
    const fetchMock = mockFetch()
    renderList()

    fireEvent.click(within(rowOf('Arroz')).getByRole('button', { name: 'Aumentar quantidade de Arroz' }))
    await waitFor(() => expect(within(rowOf('Arroz')).getByText('3')).toBeTruthy())
    fireEvent.click(within(rowOf('Arroz')).getByRole('button', { name: 'Diminuir quantidade de Arroz' }))
    await waitFor(() => expect(within(rowOf('Arroz')).getByText('2')).toBeTruthy())

    expect(writes(fetchMock)).toEqual([
      { method: 'PATCH', path: '/api/list/i1', body: { qty: 3 } },
      { method: 'PATCH', path: '/api/list/i1', body: { qty: 2 } },
    ])
    const minusAtOne = within(rowOf('Leite')).getByRole('button', { name: 'Diminuir quantidade de Leite' }) as HTMLButtonElement
    expect(minusAtOne.disabled).toBe(true)
  })

  it('remover apaga só esse item, sem confirmação', async () => {
    const fetchMock = mockFetch()
    renderList()

    fireEvent.click(within(rowOf('Arroz')).getByRole('button', { name: 'Remover Arroz' }))

    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Arroz' })).toBeNull())
    expect(writes(fetchMock)).toEqual([{ method: 'DELETE', path: '/api/list/i1', body: undefined }])
    expect(screen.getByRole('checkbox', { name: 'Leite' })).toBeTruthy()
  })

  it('lista vazia mostra "A lista está vazia" com o convite para adicionar produtos', () => {
    server.listItems = []
    mockFetch()
    renderList()

    expect(screen.getByText('A lista está vazia')).toBeTruthy()
    expect(screen.getByText(/Pesquise um produto/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Concluir compras' })).toBeNull()
  })
})

describe('ListScreen: concluir compras', () => {
  it('"Concluir compras" envia o storeId da loja "Estou em", apaga os comprados e confirma', async () => {
    const fetchMock = mockFetch()
    renderList()

    fireEvent.click(screen.getByRole('button', { name: 'Concluir compras' }))

    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'Massa' })).toBeNull())
    expect(writes(fetchMock)).toEqual([{ method: 'POST', path: '/api/list/checkout', body: { storeId: 's1' } }])
    for (const name of ['Arroz', 'Leite', 'Ovos']) expect(screen.getByRole('checkbox', { name })).toBeTruthy()
    expect((await screen.findByRole('status')).textContent).toBe('Compras guardadas')
  })

  it('depois de concluir aparece Desfazer, que repõe a ida', async () => {
    const fetchMock = mockFetch((method, path) => (path.includes('/restore') ? json({ ok: true, restored: 1, skipped: 0 }) : undefined))
    renderList()
    fireEvent.click(screen.getByRole('button', { name: 'Concluir compras' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Desfazer' }))
    await waitFor(() => expect(writes(fetchMock).at(-1)).toEqual({ method: 'POST', path: '/api/purchases/trips/t1/restore', body: { bought: true } }))
  })

  it('o botão está desativado sem itens comprados e o antigo "Limpar comprados" não existe', () => {
    server.listItems = server.listItems.filter((item) => !item.bought)
    mockFetch()
    renderList()

    expect((screen.getByRole('button', { name: 'Concluir compras' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Limpar comprados' })).toBeNull()
  })

  it('sem rede mostra o erro e mantém os itens', async () => {
    mockFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    renderList()

    fireEvent.click(screen.getByRole('button', { name: 'Concluir compras' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sem ligação/)
    expect(screen.getByRole('checkbox', { name: 'Massa' })).toBeTruthy()
  })
})

describe('ListScreen: agrupar por categoria', () => {
  beforeEach(() => {
    server.categories = [
      { id: 'c1', name: 'Mercearia', emoji: null },
      { id: 'c2', name: 'Laticínios', emoji: null },
    ]
    server.products = server.products.map((p) => ({ ...p, categoryId: p.id === 'p2' ? 'c2' : p.id === 'p1' || p.id === 'p5' ? 'c1' : null }))
  })

  it('alternar Agrupar por muda os grupos e a escolha mantém-se', () => {
    mockFetch()
    renderList()
    expect(groupHeadings()).toContain('Pingo Doce (aqui)')

    fireEvent.click(screen.getByRole('button', { name: 'Categoria' }))
    expect(groupHeadings()).toEqual(['Laticínios', 'Mercearia', 'Sem categoria'])
    expect(localStorage.getItem('app-compras.listGroupBy')).toBe('category')

    cleanup()
    renderList()
    expect(groupHeadings()).toEqual(['Laticínios', 'Mercearia', 'Sem categoria'])
  })

  it('na vista por categoria a linha mostra a loja como etiqueta', () => {
    localStorage.setItem('app-compras.listGroupBy', 'category')
    mockFetch()
    renderList()
    expect(groupRows('Mercearia').join('|')).toContain('Pingo Doce')
    expect(groupRows('Laticínios').join('|')).toContain('Lidl')
  })
})

describe('ListScreen: falhas de gravação', () => {
  it('sem ligação, marcar mostra "Sem ligação", não altera o item e não repete o pedido', async () => {
    const fetchMock = mockFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    renderList()

    fireEvent.click(checkbox('Arroz'))

    expect((await screen.findByRole('alert')).textContent).toContain('Sem ligação')
    expect(checkbox('Arroz').checked).toBe(false)
    expect(groupRows('Pingo Doce (aqui)')[0]).toContain('Arroz')
    expect(writes(fetchMock)).toHaveLength(1)
  })

  it('erro do servidor ao remover mostra o alerta e mantém o item', async () => {
    mockFetch(() => json({ error: 'Não encontrado.' }, 404))
    renderList()

    fireEvent.click(within(rowOf('Arroz')).getByRole('button', { name: 'Remover Arroz' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Não encontrado.')
    expect(screen.getByRole('checkbox', { name: 'Arroz' })).toBeTruthy()
  })

  it('sessão terminada não mostra erro e avisa a aplicação', async () => {
    mockFetch(() => json({ error: 'x' }, 401))
    const { onUnauthorized } = renderList()

    fireEvent.click(checkbox('Arroz'))

    await waitFor(() => expect(onUnauthorized).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(checkbox('Arroz').checked).toBe(false)
  })
})

describe('ListScreen: adicionar produto', () => {
  const search = (value: string) => fireEvent.change(screen.getByLabelText('Adicionar produto'), { target: { value } })

  it('pesquisa sem distinguir maiúsculas nem acentos e adiciona com quantidade 1', async () => {
    const fetchMock = mockFetch()
    renderList()

    search('MACA')
    fireEvent.click(screen.getByRole('button', { name: 'Maçã' }))

    expect(await screen.findByRole('checkbox', { name: 'Maçã' })).toBeTruthy()
    expect(writes(fetchMock)).toEqual([{ method: 'POST', path: '/api/list', body: { productId: 'p4', qty: 1 } }])
    expect(screen.getByRole('region', { name: 'Sem loja definida' })).toBeTruthy()
    expect((screen.getByLabelText('Adicionar produto') as HTMLInputElement).value).toBe('')
  })

  it('os produtos que já estão na lista não são oferecidos e aparecem como "Já na lista"', () => {
    mockFetch()
    renderList()

    search('arroz')

    expect(screen.queryByRole('button', { name: 'Arroz' })).toBeNull()
    const result = screen.getByText('Já na lista').closest('li') as HTMLElement
    expect(result.textContent).toContain('Arroz')
  })

  it('pesquisa sem resultados mostra uma mensagem', () => {
    mockFetch()
    renderList()

    search('xyz')

    expect(screen.getByText('Nenhum produto encontrado.')).toBeTruthy()
  })

  it('sem produtos mostra a indicação para criar um em Produtos', () => {
    server = { ...structuredClone(initial), products: [], offers: [], choices: [], listItems: [] }
    mockFetch()
    renderList()

    expect(screen.getByText(/Crie o primeiro no separador Produtos/)).toBeTruthy()
    expect(screen.queryByLabelText('Adicionar produto')).toBeNull()
  })

  it('erro ao adicionar mostra o alerta', async () => {
    mockFetch(() => json({ error: 'Produto inválido.' }, 400))
    renderList()

    search('maca')
    fireEvent.click(screen.getByRole('button', { name: 'Maçã' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Produto inválido.')
    expect(screen.queryByRole('checkbox', { name: 'Maçã' })).toBeNull()
  })
})

describe('ListScreen: total estimado', () => {
  it('soma preço da embalagem x quantidade dos itens por comprar quando todos têm preço de embalagem', () => {
    server.listItems = server.listItems.filter((item) => item.id !== 'i3')
    mockFetch()
    renderList()

    expect(screen.getByText('Total estimado: 3,37 €')).toBeTruthy()
  })

  it('inclui só os itens com preço e avisa dos que ficam de fora', () => {
    mockFetch()
    renderList()

    expect(screen.getByText(/sem preço de embalagem, não incluídos/)).toBeTruthy()
    expect(screen.getByText(/^Total \(\d+ com preço\)$/)).toBeTruthy()
  })

  it('não conta itens com preço só por kg/L', () => {
    server.listItems = server.listItems.filter((item) => item.id !== 'i3')
    server.offers = server.offers.map((o) => (o.id === 'o1' ? { ...o, priceMode: 'per_base' as const, packQty: null, packUnit: null } : o))
    mockFetch()
    renderList()

    expect(screen.getByText(/sem preço de embalagem, não incluídos/)).toBeTruthy()
  })

  it('ignora os itens comprados e é omitido quando tudo está comprado', () => {
    server.listItems = [{ id: 'i4', productId: 'p5', qty: 1, bought: true }]
    mockFetch()
    renderList()

    expect(screen.queryByText(/Total estimado/)).toBeNull()
  })
})

describe('ProductScreen: abrir a partir da lista', () => {
  it('com initialProductId abre o detalhe desse produto', () => {
    mockFetch()
    function Harness() {
      const [snapshot, setSnapshot] = useState(server)
      return (
        <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={setSnapshot} onUnauthorized={() => {}}>
          <ProductScreen initialProductId="p3" />
        </AppDataProvider>
      )
    }
    render(<Harness />)

    expect(screen.getByRole('heading', { name: 'Ovos' })).toBeTruthy()
  })
})
