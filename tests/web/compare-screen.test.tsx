import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState, type ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Offer, Snapshot } from '../../src/shared/types'
import { AppDataProvider, CURRENT_STORE_KEY } from '../../src/web/appData'
import { clearLocalSnapshot } from '../../src/web/localStore'
import { storeColor } from '../../src/web/storeColor'
import { CompareScreen } from '../../src/web/screens/CompareScreen'
import { ProductScreen } from '../../src/web/screens/ProductScreen'

const base: Offer = {
  id: 'o1',
  productId: 'p1',
  storeId: 's1',
  brand: 'Cigala',
  packQty: 1,
  packUnit: 'kg',
  priceMode: 'pack',
  priceCents: 129,
  pricePerBaseCents: 129,
  nutrition: null,
  quality: 4,
  notes: 'Pacote azul',
  updatedAt: '2026-11-01T10:00:00.000Z',
  previousPriceCents: null,
  priceChangedAt: null,
}

const initial: Snapshot = {
  categories: [],
  stores: [
    { id: 's1', name: 'Pingo Doce' },
    { id: 's2', name: 'Lidl' },
  ],
  products: [
    { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p2', name: 'Maçã', kind: 'weight', categoryId: null, emoji: null },
    { id: 'p3', name: 'Ovos', kind: 'count', categoryId: null, emoji: null },
  ],
  offers: [
    base,
    { ...base, id: 'o2', storeId: 's2', packQty: 500, packUnit: 'g', priceCents: 95, pricePerBaseCents: 190, quality: null, notes: '' },
    {
      ...base,
      id: 'o3',
      brand: 'Bom Sucesso',
      priceCents: 99,
      pricePerBaseCents: 99,
      quality: 5,
      notes: '',
      nutrition: { energyKcal: 350, fat: 1.6, carbs: 77.5 },
    },
  ],
  choices: [{ productId: 'p1', kind: 'offer', offerId: 'o2' }],
  listItems: [],
}

type Handler = (method: string, path: string, body: any) => Response | Promise<Response> | undefined

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let server: Snapshot

function fakeApi(method: string, path: string, body: any): Response {
  const id = path.split('/')[3] ?? ''
  if (method === 'PUT' && path.startsWith('/api/choices/')) {
    const choice = { productId: id, kind: body.kind, offerId: body.offerId ?? null }
    server.choices = [...server.choices.filter((c) => c.productId !== id), choice]
    return json(choice)
  }
  if (method === 'DELETE' && path.startsWith('/api/offers/')) {
    server.offers = server.offers.filter((o) => o.id !== id)
    return json({ ok: true })
  }
  if (method === 'DELETE' && path.startsWith('/api/products/')) {
    server.products = server.products.filter((p) => p.id !== id)
    server.offers = server.offers.filter((o) => o.productId !== id)
    return json({ ok: true })
  }
  if (method === 'PATCH' && path.startsWith('/api/products/')) {
    server.products = server.products.map((p) => (p.id === id ? { ...p, name: body.name } : p))
    return json(server.products.find((p) => p.id === id))
  }
  if (method === 'POST' && path === '/api/products') {
    const product = { id: 'new1', name: body.name, kind: body.kind, categoryId: null, emoji: null }
    server.products = [...server.products, product]
    return json(product, 201)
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

function renderScreen(ui: ReactElement) {
  const onUnauthorized = vi.fn()
  function Harness() {
    const [snapshot, setSnapshot] = useState(server)
    return (
      <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={setSnapshot} onUnauthorized={onUnauthorized}>
        {ui}
      </AppDataProvider>
    )
  }
  render(<Harness />)
  return { onUnauthorized }
}

const offerRows = () => within(screen.getByRole('list', { name: 'Ofertas' })).getAllByRole('listitem')
const rowTexts = () => offerRows().map((row) => row.textContent ?? '')
const openProduct = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const rowOf = (text: string) => offerRows().find((row) => row.textContent?.includes(text)) as HTMLElement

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

describe('ProductScreen: lista', () => {
  it('lista os produtos e pesquisa sem distinguir maiúsculas nem acentos', () => {
    mockFetch()
    renderScreen(<ProductScreen />)

    expect(screen.getByRole('button', { name: 'Arroz' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Pesquisar produto'), { target: { value: 'MACA' } })

    expect(screen.getByRole('button', { name: 'Maçã' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Arroz' })).toBeNull()
  })

  it('pesquisa sem resultados mostra uma mensagem', () => {
    mockFetch()
    renderScreen(<ProductScreen />)

    fireEvent.change(screen.getByLabelText('Pesquisar produto'), { target: { value: 'xyz' } })

    expect(screen.getByText('Nenhum produto encontrado.')).toBeTruthy()
  })

  it('cria um produto com o tipo de unidade escolhido e abre o detalhe', async () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)

    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: '  Leite ' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Volume (L)' }))
    expect(screen.getByRole('radio', { name: 'Peso (kg)' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Unidades' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Criar produto' }))

    expect(await screen.findByRole('heading', { name: 'Leite' })).toBeTruthy()
    expect(writes(fetchMock)).toEqual([{ method: 'POST', path: '/api/products', body: { name: 'Leite', kind: 'volume' } }])
  })

  it('mostra o erro ao criar e mantém o formulário', async () => {
    mockFetch(() => json({ error: 'Indique um nome.' }, 400))
    renderScreen(<ProductScreen />)

    fireEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    fireEvent.change(screen.getByLabelText('Nome do produto'), { target: { value: 'Leite' } })
    fireEvent.click(screen.getByRole('button', { name: 'Criar produto' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Indique um nome.')
    expect((screen.getByLabelText('Nome do produto') as HTMLInputElement).value).toBe('Leite')
  })
})

describe('ProductScreen: detalhe', () => {
  it('mostra as ofertas ordenadas pelo preço por kg', () => {
    mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    expect(screen.getByRole('heading', { name: 'Arroz' })).toBeTruthy()
    const texts = rowTexts()
    expect(texts).toHaveLength(3)
    expect(texts[0]).toContain('Bom Sucesso')
    expect(texts[1]).toContain('Cigala')
    expect(texts[1]).toContain('Pingo Doce')
    expect(texts[2]).toContain('Lidl')
  })

  it('cada oferta mostra loja, marca, tamanho, preço, preço por kg, nota, observações e data', () => {
    mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    const row = within(rowOf('Lidl'))
    expect(row.getByText('Cigala')).toBeTruthy()
    expect(row.getByText('500 g')).toBeTruthy()
    expect(row.getByText('0,95 €')).toBeTruthy()
    expect(row.getByText('1,90 €/kg')).toBeTruthy()
    expect(row.getByText('01/11/2026')).toBeTruthy()

    const rated = within(rowOf('1,29 €/kg'))
    expect(rated.getByText('Pingo Doce')).toBeTruthy()
    expect(rated.getByText('4/5', { exact: false })).toBeTruthy()
    expect(rated.getByText('Pacote azul')).toBeTruthy()
  })

  it('produto sem ofertas mostra "Ainda sem ofertas" e um botão para adicionar', () => {
    mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Ovos')

    expect(screen.getByText('Ainda sem ofertas')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Adicionar oferta' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'A mais barata de qualquer marca' })).toBeNull()
  })

  it('"Adicionar oferta" abre o formulário e devolve o foco ao botão ao cancelar', () => {
    mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Ovos')

    const trigger = screen.getByRole('button', { name: 'Adicionar oferta' })
    trigger.focus()
    fireEvent.click(trigger)
    expect(screen.getByLabelText('Marca')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(screen.queryByLabelText('Marca')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Adicionar oferta' }))
  })

  it('depois de gravar, a mensagem "Oferta criada" fica visível com o formulário fechado e some na ação seguinte', async () => {
    mockFetch((method, path) =>
      method === 'POST' && path === '/api/offers' ? json({ offer: { ...base, id: 'o9', productId: 'p3' }, created: true }, 201) : undefined,
    )
    renderScreen(<ProductScreen />)
    openProduct('Ovos')

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar oferta' }))
    fireEvent.change(screen.getByLabelText('Marca'), { target: { value: 'Campo' } })
    fireEvent.change(screen.getByLabelText('Preço da embalagem'), { target: { value: '2,10' } })
    fireEvent.change(screen.getByLabelText('Tamanho'), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(screen.queryByLabelText('Marca')).toBeNull())
    expect(screen.getByRole('status').textContent).toBe('Oferta criada')

    fireEvent.click(screen.getAllByRole('button', { name: 'Adicionar oferta' })[0] as HTMLElement)
    expect(screen.queryByText('Oferta criada')).toBeNull()
  })

  it('depois de atualizar uma oferta existente mostra "Oferta atualizada" com o formulário fechado', async () => {
    mockFetch((method, path) => (method === 'POST' && path === '/api/offers' ? json({ offer: base, created: false }, 200) : undefined))
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar oferta' }))
    fireEvent.change(screen.getByLabelText('Marca'), { target: { value: 'cigala' } })
    fireEvent.change(screen.getByLabelText('Preço da embalagem'), { target: { value: '1,10' } })
    fireEvent.change(screen.getByLabelText('Tamanho'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    await waitFor(() => expect(screen.queryByLabelText('Marca')).toBeNull())
    expect(screen.getByRole('status').textContent).toBe('Oferta atualizada')
  })

  it('editar uma oferta abre o formulário preenchido e devolve o foco ao botão de editar', () => {
    mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    const edit = within(rowOf('Lidl')).getByRole('button', { name: /^Editar/ })
    edit.focus()
    fireEvent.click(edit)
    expect((screen.getByLabelText('Marca') as HTMLInputElement).value).toBe('Cigala')
    expect((screen.getByLabelText('Preço da embalagem') as HTMLInputElement).value).toBe('0,95')

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(document.activeElement).toBe(within(rowOf('Lidl')).getByRole('button', { name: /^Editar/ }))
  })

  it('"Escolher esta" grava a escolha com kind offer e marca a oferta escolhida', async () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    expect(within(rowOf('Lidl')).getByRole('button', { name: 'Escolher esta' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(rowOf('Bom Sucesso')).getByRole('button', { name: 'Escolher esta' }))

    await waitFor(() =>
      expect(within(rowOf('Bom Sucesso')).getByRole('button', { name: 'Escolher esta' }).getAttribute('aria-pressed')).toBe('true'),
    )
    expect(writes(fetchMock)).toEqual([
      { method: 'PUT', path: '/api/choices/p1', body: { kind: 'offer', offerId: 'o3' } },
    ])
    expect(within(rowOf('Lidl')).getByRole('button', { name: 'Escolher esta' }).getAttribute('aria-pressed')).toBe('false')
    expect(within(rowOf('Bom Sucesso')).getByText('Escolhida')).toBeTruthy()
  })

  it('"A mais barata de qualquer marca" grava kind cheapest', async () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    const cheapest = screen.getByRole('button', { name: 'A mais barata de qualquer marca' })
    expect(cheapest.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(cheapest)

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'A mais barata de qualquer marca' }).getAttribute('aria-pressed')).toBe('true'),
    )
    expect(writes(fetchMock)).toEqual([{ method: 'PUT', path: '/api/choices/p1', body: { kind: 'cheapest' } }])
  })

  it('erro ao escolher mostra um alerta e mantém a escolha anterior', async () => {
    mockFetch(() => json({ error: 'Oferta inválida.' }, 400))
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(within(rowOf('Bom Sucesso')).getByRole('button', { name: 'Escolher esta' }))

    expect((await screen.findByRole('alert')).textContent).toBe('Oferta inválida.')
    expect(within(rowOf('Lidl')).getByRole('button', { name: 'Escolher esta' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('sessão terminada ao escolher não mostra erro e avisa a aplicação', async () => {
    const { onUnauthorized } = renderScreen(<ProductScreen />)
    mockFetch(() => json({ error: 'x' }, 401))
    openProduct('Arroz')

    fireEvent.click(within(rowOf('Bom Sucesso')).getByRole('button', { name: 'Escolher esta' }))

    await waitFor(() => expect(onUnauthorized).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('apagar uma oferta pede confirmação e depois apaga', async () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(within(rowOf('Bom Sucesso')).getByRole('button', { name: /^Apagar/ }))
    expect(writes(fetchMock)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar apagar' }))

    await waitFor(() => expect(offerRows()).toHaveLength(2))
    expect(writes(fetchMock)).toEqual([{ method: 'DELETE', path: '/api/offers/o3', body: undefined }])
  })

  it('cancelar a confirmação não apaga nada', () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(within(rowOf('Bom Sucesso')).getByRole('button', { name: /^Apagar/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(offerRows()).toHaveLength(3)
    expect(writes(fetchMock)).toHaveLength(0)
  })

  it('apagar o produto avisa que remove as ofertas e as entradas da lista, e volta à lista', async () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(screen.getByRole('button', { name: 'Apagar produto' }))
    expect(screen.getByText(/remove também as suas ofertas e as entradas na lista/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar apagar' }))

    expect(await screen.findByLabelText('Pesquisar produto')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Arroz' })).toBeNull()
    expect(writes(fetchMock)).toEqual([{ method: 'DELETE', path: '/api/products/p1', body: undefined }])
  })

  it('renomeia o produto', async () => {
    const fetchMock = mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(screen.getByRole('button', { name: 'Renomear produto' }))
    fireEvent.change(screen.getByLabelText('Novo nome do produto'), { target: { value: 'Arroz agulha' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByRole('heading', { name: 'Arroz agulha' })).toBeTruthy()
    expect(writes(fetchMock)).toEqual([{ method: 'PATCH', path: '/api/products/p1', body: { name: 'Arroz agulha' } }])
  })

  it('o botão de voltar regressa à lista', () => {
    mockFetch()
    renderScreen(<ProductScreen />)
    openProduct('Arroz')

    fireEvent.click(screen.getByRole('button', { name: 'Voltar aos produtos' }))

    expect(screen.getByLabelText('Pesquisar produto')).toBeTruthy()
  })
})

describe('CompareScreen', () => {
  function openCompare(name = 'Arroz') {
    mockFetch()
    renderScreen(<CompareScreen />)
    openProduct(name)
  }

  it('sem produto escolhido pede para escolher e pesquisa por nome', () => {
    mockFetch()
    renderScreen(<CompareScreen />)

    fireEvent.change(screen.getByLabelText('Pesquisar produto'), { target: { value: 'ovo' } })

    expect(screen.getByRole('button', { name: 'Ovos' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Arroz' })).toBeNull()
  })

  it('mostra as ofertas ordenadas pelo preço por unidade base', () => {
    openCompare()

    const texts = rowTexts()
    expect(texts).toHaveLength(3)
    expect(texts[0]).toContain('Bom Sucesso')
    expect(texts[0]).toContain('0,99 €/kg')
    expect(texts[1]).toContain('1,29 €/kg')
    expect(texts[2]).toContain('1,90 €/kg')
  })

  it('marca a mais barata e a oferta escolhida', () => {
    openCompare()

    expect(within(rowOf('Bom Sucesso')).getByText('Mais barata')).toBeTruthy()
    expect(within(rowOf('Lidl')).getByText('Escolhida')).toBeTruthy()
    expect(screen.getAllByText('Mais barata')).toHaveLength(1)
    expect(screen.getAllByText('Escolhida')).toHaveLength(1)
  })

  it('cada linha mostra loja, marca, tamanho, preço, preço por kg, nota e data', () => {
    openCompare()

    const row = within(rowOf('Lidl'))
    expect(row.getByText('500 g')).toBeTruthy()
    expect(row.getByText('0,95 €')).toBeTruthy()
    expect(row.getByText('1,90 €/kg')).toBeTruthy()
    expect(row.getByText('01/11/2026')).toBeTruthy()
    expect(within(rowOf('Bom Sucesso')).getByText('5/5', { exact: false })).toBeTruthy()
    expect(within(rowOf('Bom Sucesso')).getByText('Nota: 5 de 5')).toBeTruthy()
  })

  it('"Mesma marca" começa na marca da oferta escolhida e mostra só essa marca', () => {
    openCompare()

    fireEvent.click(screen.getByRole('button', { name: 'Mesma marca' }))

    expect((screen.getByLabelText('Marca') as HTMLSelectElement).value).toBe('Cigala')
    const texts = rowTexts()
    expect(texts).toHaveLength(2)
    expect(texts.every((text) => text.includes('Cigala'))).toBe(true)
    expect(screen.getByRole('button', { name: 'Mesma marca' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('mudar o seletor de marca filtra e "Qualquer marca" volta a mostrar tudo', () => {
    openCompare()

    expect(screen.queryByLabelText('Marca')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mesma marca' }))
    fireEvent.change(screen.getByLabelText('Marca'), { target: { value: 'Bom Sucesso' } })
    expect(rowTexts()).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Qualquer marca' }))

    expect(rowTexts()).toHaveLength(3)
    expect(screen.queryByLabelText('Marca')).toBeNull()
  })

  it('sem escolha, "Mesma marca" começa na marca da oferta mais barata', () => {
    server.choices = []
    openCompare()

    fireEvent.click(screen.getByRole('button', { name: 'Mesma marca' }))

    expect((screen.getByLabelText('Marca') as HTMLSelectElement).value).toBe('Bom Sucesso')
  })

  it('a informação nutricional só aparece quando existe e começa fechada', () => {
    openCompare()

    expect(screen.getAllByText('Nutrição')).toHaveLength(2)
    const details = within(rowOf('Bom Sucesso')).getByText('Nutrição').closest('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    fireEvent.click(within(details).getByText('Nutrição'))
    expect(details.open).toBe(true)
    expect(within(details).getByText('Nutrição por 100 g/ml')).toBeTruthy()
    expect(within(details).getByText('Energia')).toBeTruthy()
    expect(within(details).getByText('350 kcal')).toBeTruthy()
    expect(within(details).getByText('Lípidos')).toBeTruthy()
    expect(within(details).queryByText('Gordura')).toBeNull()
    expect(within(details).getByText('1,6 g')).toBeTruthy()
    expect(within(details).getByText('Hidratos de carbono')).toBeTruthy()
    expect(within(details).getByText('77,5 g')).toBeTruthy()
  })

  it('a vista Nutrição compara as ofertas lado a lado', () => {
    openCompare()

    fireEvent.click(screen.getByRole('button', { name: 'Nutrição' }))
    const table = screen.getByRole('region', { name: 'Comparação de nutrição' })
    expect(within(table).getByText('Energia (kcal)')).toBeTruthy()
    expect(within(table).getByText('350')).toBeTruthy()
    expect(within(table).getAllByText('–').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Preço' }))
    expect(screen.queryByRole('region', { name: 'Comparação de nutrição' })).toBeNull()
  })

  describe('barras de preço', () => {
    const deltaTexts = () => screen.queryAllByText(/^\+\d/).map((node) => node.textContent)
    const barOf = (row: HTMLElement) => row.querySelector('.price-bar') as HTMLElement | null

    it('a mais barata é a etiqueta com o preço grande em .num e o texto "Mais barata"', () => {
      openCompare()

      const row = rowOf('Bom Sucesso')
      expect(row.classList.contains('cheapest')).toBe(true)
      const amount = row.querySelector('.offer-amount') as HTMLElement
      expect(amount.classList.contains('num')).toBe(true)
      expect(amount.textContent).toBe('0,99 €')
      expect(row.querySelector('.offer-unit')?.textContent).toBe('/kg')
      expect(within(row).getByText('Mais barata')).toBeTruthy()
      expect(barOf(row)).toBeNull()
      expect(rowOf('Lidl').classList.contains('cheapest')).toBe(false)
    })

    it('as outras linhas mostram a diferença para a mais barata, com contexto para leitor de ecrã', () => {
      openCompare()

      expect(within(rowOf('1,29 €/kg')).getByText('+0,30 €/kg').classList.contains('num')).toBe(true)
      expect(within(rowOf('Lidl')).getByText('+0,91 €/kg')).toBeTruthy()
      expect(within(rowOf('Bom Sucesso')).queryByText(/^\+\d/)).toBeNull()
      const hidden = within(rowOf('Lidl')).getByText('mais cara do que a mais barata', { exact: false })
      expect(hidden.classList.contains('visually-hidden')).toBe(true)
    })

    it('o texto escondido da diferença não tem sinal de mais e vem separado do preço escondido', () => {
      openCompare()

      const row = rowOf('Lidl')
      const hidden = within(row).getByText('mais cara do que a mais barata', { exact: false })
      expect(hidden.textContent).toBe(', 0,91 €/kg mais cara do que a mais barata')
      expect(hidden.textContent).not.toContain('+')
      expect(within(row).getByText('+0,91 €/kg').closest('[aria-hidden="true"]')).not.toBeNull()
    })

    it('com preços por unidade fracionários, a diferença sai dos preços mostrados', () => {
      server.offers = [
        { ...base, id: 'o1', brand: 'Alfa', pricePerBaseCents: 99.5 },
        { ...base, id: 'o2', brand: 'Beta', storeId: 's2', pricePerBaseCents: 100.4 },
      ]
      openCompare()

      const row = rowOf('Beta')
      expect(row.querySelector('.offer-amount')?.textContent).toBe('1,00 €')
      expect(rowOf('Alfa').querySelector('.offer-amount')?.textContent).toBe('1,00 €')
      expect(deltaTexts()).toEqual([])
      expect(row.querySelector('.offer-delta')).toBeNull()
    })

    it('com preços fracionários que arredondam para cêntimos diferentes mostra a diferença dos preços mostrados', () => {
      server.offers = [
        { ...base, id: 'o1', brand: 'Alfa', pricePerBaseCents: 99.4 },
        { ...base, id: 'o2', brand: 'Beta', storeId: 's2', pricePerBaseCents: 99.6 },
      ]
      openCompare()

      expect(rowOf('Alfa').querySelector('.offer-amount')?.textContent).toBe('0,99 €')
      expect(rowOf('Beta').querySelector('.offer-amount')?.textContent).toBe('1,00 €')
      expect(deltaTexts()).toEqual(['+0,01 €/kg'])
    })

    it('a barra é decorativa e a largura vem de --ratio', () => {
      openCompare()

      const bars = document.querySelectorAll('.price-bar')
      expect(bars).toHaveLength(2)
      bars.forEach((bar) => expect(bar.getAttribute('aria-hidden')).toBe('true'))
      expect(Number((barOf(rowOf('Lidl')) as HTMLElement).style.getPropertyValue('--ratio'))).toBe(1)
      expect(Number((barOf(rowOf('1,29 €/kg')) as HTMLElement).style.getPropertyValue('--ratio'))).toBeCloseTo(129 / 190, 2)
    })

    it('a fita lateral usa a cor da loja', () => {
      openCompare()

      expect(rowOf('Lidl').style.getPropertyValue('--store')).toBe(`var(--store-${storeColor('s2').index})`)
      expect(rowOf('Bom Sucesso').style.getPropertyValue('--store')).toBe(`var(--store-${storeColor('s1').index})`)
    })

    it('com o mesmo preço por unidade não mostra diferença nem dá erro', () => {
      server.offers = [
        { ...base, id: 'o1', pricePerBaseCents: 99 },
        { ...base, id: 'o3', storeId: 's2', brand: 'Bom Sucesso', pricePerBaseCents: 99 },
      ]
      openCompare()

      expect(rowTexts()).toHaveLength(2)
      expect(deltaTexts()).toEqual([])
      expect(screen.queryByText(/0,00 €\/kg/)).toBeNull()
      expect(document.querySelectorAll('.price-bar')).toHaveLength(1)
    })

    it('com uma só oferta não há diferença', () => {
      server.offers = [base]
      openCompare()

      expect(rowTexts()).toHaveLength(1)
      expect(deltaTexts()).toEqual([])
      expect(document.querySelectorAll('.price-bar')).toHaveLength(0)
    })

    it('em "Mesma marca" as barras e a diferença usam só as ofertas filtradas', () => {
      openCompare()
      expect(deltaTexts()).toEqual(['+0,30 €/kg', '+0,91 €/kg'])

      fireEvent.click(screen.getByRole('button', { name: 'Mesma marca' }))

      expect(deltaTexts()).toEqual(['+0,61 €/kg'])
      expect(document.querySelectorAll('.price-bar')).toHaveLength(1)
      expect(screen.queryByText('+0,91 €/kg')).toBeNull()
    })

    it('se a mais barata também é a escolhida, a mesma etiqueta mostra os dois textos', () => {
      server.choices = [{ productId: 'p1', kind: 'cheapest', offerId: null }]
      openCompare()

      const labels = document.querySelectorAll('.offer.cheapest')
      expect(labels).toHaveLength(1)
      expect(within(labels[0] as HTMLElement).getByText('Mais barata')).toBeTruthy()
      expect(within(labels[0] as HTMLElement).getByText('Escolhida')).toBeTruthy()
      expect(screen.getAllByText('Escolhida')).toHaveLength(1)
    })
  })

  it('produto sem ofertas mostra a mensagem de estado vazio', () => {
    openCompare('Ovos')

    expect(screen.getByText('Ainda sem ofertas')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Mesma marca' })).toBeNull()
  })

  it('"Mudar de produto" volta à pesquisa', () => {
    openCompare()

    fireEvent.click(screen.getByRole('button', { name: 'Mudar de produto' }))

    expect(screen.getByLabelText('Pesquisar produto')).toBeTruthy()
  })
})
