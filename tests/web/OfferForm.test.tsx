import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Offer, Product, Snapshot } from '../../src/shared/types'
import { AppDataProvider, CURRENT_STORE_KEY } from '../../src/web/appData'
import { OfferForm } from '../../src/web/components/OfferForm'
import { clearLocalSnapshot } from '../../src/web/localStore'

const rice: Product = { id: 'p1', name: 'Arroz', kind: 'weight', categoryId: null, emoji: null }
const milk: Product = { id: 'p2', name: 'Leite', kind: 'volume', categoryId: null, emoji: null }
const eggs: Product = { id: 'p3', name: 'Ovos', kind: 'count', categoryId: null, emoji: null }

const existingOffer: Offer = {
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
  notes: '',
  updatedAt: '2026-11-01T10:00:00.000Z',
  previousPriceCents: null,
  priceChangedAt: null,
}

const snapshot: Snapshot = {
  categories: [],
  stores: [
    { id: 's1', name: 'Pingo Doce' },
    { id: 's2', name: 'Lidl' },
  ],
  products: [rice, milk, eggs],
  offers: [
    existingOffer,
    { ...existingOffer, id: 'o2', storeId: 's2', brand: 'CIGALA' },
    { ...existingOffer, id: 'o3', brand: 'Bom Sucesso' },
    { ...existingOffer, id: 'o4', productId: 'p2', brand: 'Mimosa' },
  ],
  choices: [],
  listItems: [],
}

type Handler = (method: string, path: string, body: unknown) => Response | Promise<Response>

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function mockFetch(handler: Handler) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    const method = init?.method ?? 'GET'
    if (method === 'GET' && String(input) === '/api/snapshot') return json(snapshot)
    return handler(method, String(input), body)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const writes = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([, init]) => (init?.method ?? 'GET') !== 'GET')

const offline = () => {
  throw new TypeError('Failed to fetch')
}

function renderForm(props: { product?: Product; offer?: Offer; onSaved?: (offer: Offer, message: string) => void } = {}) {
  const onSaved = props.onSaved ?? vi.fn()
  const onCancel = vi.fn()
  const onUnauthorized = vi.fn()
  const { unmount } = render(
    <AppDataProvider snapshot={snapshot} reload={async () => {}} onSnapshot={() => {}} onUnauthorized={onUnauthorized}>
      <OfferForm product={props.product ?? rice} offer={props.offer} onSaved={onSaved} onCancel={onCancel} />
    </AppDataProvider>,
  )
  return { onSaved, onCancel, onUnauthorized, unmount }
}

const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

const typeInTextbox = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } })

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

beforeEach(async () => {
  await clearLocalSnapshot()
  localStorage.clear()
  localStorage.setItem(CURRENT_STORE_KEY, 's1')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('OfferForm: campos e preço por unidade', () => {
  it('mostra o preço por kg calculado enquanto se escreve', () => {
    renderForm()

    type('Preço da embalagem', '0,95')
    type('Tamanho', '500')

    expect(screen.getByText('1,90 €/kg')).toBeTruthy()
  })

  it('mostra o preço por litro e por unidade', () => {
    const { unmount } = renderForm({ product: milk })
    type('Preço da embalagem', '0,79')
    type('Tamanho', '1')
    fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'l' } })
    expect(screen.getByText('0,79 €/L')).toBeTruthy()
    unmount()

    renderForm({ product: eggs })
    fireEvent.click(screen.getByRole('radio', { name: 'Preço por unidade' }))
    typeInTextbox('Preço por unidade', '0,42')
    expect(screen.getByText('0,42 €/un')).toBeTruthy()
  })

  it('a loja atual vem preenchida', () => {
    renderForm()

    expect((screen.getByLabelText('Loja') as HTMLSelectElement).value).toBe('s1')
  })

  it('só oferece unidades compatíveis com o produto', () => {
    renderForm({ product: rice })

    const unit = screen.getByLabelText('Unidade')
    const names = within(unit).getAllByRole('option').map((option) => option.textContent)
    expect(names).toEqual(['g', 'kg'])
    expect(screen.queryByRole('option', { name: 'ml' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'L' })).toBeNull()
  })

  it('num produto de volume oferece ml e L', () => {
    renderForm({ product: milk })

    const names = within(screen.getByLabelText('Unidade')).getAllByRole('option').map((option) => option.textContent)
    expect(names).toEqual(['ml', 'L'])
  })

  it('usa teclado numérico nos campos de preço e tamanho', () => {
    renderForm()

    expect(screen.getByLabelText('Preço da embalagem').getAttribute('inputmode')).toBe('decimal')
    expect(screen.getByLabelText('Tamanho').getAttribute('inputmode')).toBe('decimal')
  })

  it('sugere as marcas já usadas no produto, sem repetir maiúsculas', () => {
    renderForm()

    const options = Array.from(document.querySelectorAll('datalist option')).map((o) => o.getAttribute('value'))
    expect(options).toEqual(['Cigala', 'Bom Sucesso'])
    const list = screen.getByLabelText('Marca').getAttribute('list')
    expect(list).toBeTruthy()
    expect(document.getElementById(list as string)?.tagName).toBe('DATALIST')
  })
})

describe('OfferForm: modos de preço', () => {
  it('num produto de peso oferece "Preço e embalagem" e "Preço por kg", sem "Preço por unidade"', () => {
    renderForm({ product: rice })

    expect(screen.getByRole('radio', { name: 'Preço e embalagem' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Preço por kg' })).toBeTruthy()
    expect(screen.queryByRole('radio', { name: 'Preço por unidade' })).toBeNull()
  })

  it('num produto de unidades não oferece preço por kg/L', () => {
    renderForm({ product: eggs })

    expect(screen.getByRole('radio', { name: 'Preço e embalagem' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Preço por unidade' })).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /Preço por (kg|L)/ })).toBeNull()
  })

  it('no modo por kg envia só o preço por kg, sem embalagem', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: true }, 201))
    renderForm()

    fireEvent.click(screen.getByRole('radio', { name: 'Preço por kg' }))
    expect(screen.queryByLabelText('Tamanho')).toBeNull()
    type('Marca', 'Cigala')
    typeInTextbox('Preço por kg', '1,89')
    expect(screen.getByText('1,89 €/kg')).toBeTruthy()
    save()

    await screen.findByText('Oferta criada')
    expect(writes(fetchMock)[0]?.[0]).toBe('/api/offers')
    expect(JSON.parse(writes(fetchMock)[0]?.[1]?.body as string)).toEqual({
      productId: 'p1',
      storeId: 's1',
      brand: 'Cigala',
      priceMode: 'per_base',
      price: '1,89',
    })
  })

  it('no modo por unidade envia embalagem de 1 un', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: true }, 201))
    renderForm({ product: eggs })

    fireEvent.click(screen.getByRole('radio', { name: 'Preço por unidade' }))
    type('Marca', 'Campo')
    typeInTextbox('Preço por unidade', '0,42')
    save()

    await screen.findByText('Oferta criada')
    expect(JSON.parse(writes(fetchMock)[0]?.[1]?.body as string)).toMatchObject({
      productId: 'p3',
      priceMode: 'pack',
      packQty: 1,
      packUnit: 'un',
      price: '0,42',
    })
  })
})

describe('OfferForm: validação', () => {
  it('aceita 1,89 e envia o texto do preço', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: true }, 201))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '1,89')
    type('Tamanho', '1')
    fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } })
    save()

    await screen.findByText('Oferta criada')
    expect(screen.queryByText(/Preço inválido/)).toBeNull()
    expect(JSON.parse(writes(fetchMock)[0]?.[1]?.body as string)).toEqual({
      productId: 'p1',
      storeId: 's1',
      brand: 'Cigala',
      priceMode: 'pack',
      price: '1,89',
      packQty: 1,
      packUnit: 'kg',
    })
  })

  it('"abc" mostra o erro junto ao campo e não grava', () => {
    const fetchMock = mockFetch(() => json({}))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', 'abc')
    type('Tamanho', '500')
    save()

    const input = screen.getByLabelText('Preço da embalagem')
    const errorId = input.getAttribute('aria-describedby')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const message = document.getElementById(errorId?.split(' ').find((id) => document.getElementById(id)?.getAttribute('role') === 'alert') ?? '')
    expect(message?.textContent).toBe('Preço inválido. Escreva, por exemplo, 1,99.')
    expect(writes(fetchMock)).toHaveLength(0)
  })

  it('pede marca e tamanho em falta', () => {
    const fetchMock = mockFetch(() => json({}))
    renderForm()

    type('Preço da embalagem', '1,99')
    save()

    expect(screen.getByText('Indique a marca.')).toBeTruthy()
    expect(screen.getByText('Indique um tamanho válido, por exemplo 500.')).toBeTruthy()
    expect(writes(fetchMock)).toHaveLength(0)
  })

  it('só envia nutrição quando algum campo está preenchido', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: true }, 201))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '1,89')
    type('Tamanho', '500')
    type('Proteína', '7,5')
    type('Sal', '0')
    save()

    await screen.findByText('Oferta criada')
    expect(JSON.parse(writes(fetchMock)[0]?.[1]?.body as string).nutrition).toEqual({ protein: 7.5, salt: 0 })
  })

  it('os campos de nutrição usam os rótulos pt-PT da lista', () => {
    renderForm()

    for (const label of ['Lípidos', 'Saturados', 'Hidratos de carbono', 'Açúcares', 'Fibra', 'Proteína', 'Sal']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
    expect(screen.queryByLabelText('Gordura')).toBeNull()
  })

  it('envia a qualidade escolhida e permite limpar', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: true }, 201))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '1,89')
    type('Tamanho', '500')
    const four = screen.getByRole('button', { name: '4 de 5' })
    fireEvent.click(four)
    expect(four.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(four)
    expect(four.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '5 de 5' }))
    save()

    await screen.findByText('Oferta criada')
    expect(JSON.parse(writes(fetchMock)[0]?.[1]?.body as string).quality).toBe(5)
  })
})

describe('OfferForm: gravar', () => {
  it('com falha de rede mostra o aviso, mantém os campos e não repete a gravação', async () => {
    const fetchMock = mockFetch(offline)
    const { onSaved } = renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '0,95')
    type('Tamanho', '500')
    save()

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('Sem ligação. Não foi possível gravar.')
    expect((screen.getByLabelText('Marca') as HTMLInputElement).value).toBe('Cigala')
    expect((screen.getByLabelText('Preço da embalagem') as HTMLInputElement).value).toBe('0,95')
    expect((screen.getByLabelText('Tamanho') as HTMLInputElement).value).toBe('500')
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(false)
    expect(writes(fetchMock)).toHaveLength(1)
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('mostra a mensagem do servidor e mantém os campos', async () => {
    mockFetch(() => json({ error: 'Já existe uma oferta igual nesta loja.' }, 409))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '0,95')
    type('Tamanho', '500')
    save()

    expect((await screen.findByRole('alert')).textContent).toBe('Já existe uma oferta igual nesta loja.')
    expect((screen.getByLabelText('Marca') as HTMLInputElement).value).toBe('Cigala')
  })

  it('com sessão terminada avisa a aplicação e não mostra erro', async () => {
    mockFetch(() => json({ error: 'Sessão terminada.' }, 401))
    const { onUnauthorized, onSaved } = renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '0,95')
    type('Tamanho', '500')
    save()

    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('desativa o botão enquanto grava e só grava uma vez', async () => {
    let release: (response: Response) => void = () => {}
    const fetchMock = mockFetch(() => new Promise<Response>((resolve) => (release = resolve)))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '0,95')
    type('Tamanho', '500')
    save()

    const button = screen.getByRole('button', { name: 'A guardar…' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(writes(fetchMock)).toHaveLength(1)

    release(json({ offer: existingOffer, created: true }, 201))
    await screen.findByText('Oferta criada')
  })

  it('gravar uma oferta que já existe (marca com outras maiúsculas) mostra "Oferta atualizada"', async () => {
    mockFetch(() => json({ offer: existingOffer, created: false }, 200))
    const { onSaved } = renderForm()

    type('Marca', 'CIGALA')
    type('Preço da embalagem', '1,29')
    type('Tamanho', '1')
    fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } })
    save()

    expect(await screen.findByText('Oferta atualizada')).toBeTruthy()
    expect(screen.queryByText('Oferta criada')).toBeNull()
    expect(onSaved).toHaveBeenCalledWith(existingOffer, 'Oferta atualizada')
  })

  it('ao editar preenche os campos e grava com PATCH, mostrando "Oferta atualizada"', async () => {
    const updated = { ...existingOffer, priceCents: 135 }
    const fetchMock = mockFetch(() => json(updated))
    const { onSaved } = renderForm({ offer: existingOffer })

    expect((screen.getByLabelText('Marca') as HTMLInputElement).value).toBe('Cigala')
    expect((screen.getByLabelText('Preço da embalagem') as HTMLInputElement).value).toBe('1,29')
    expect((screen.getByLabelText('Tamanho') as HTMLInputElement).value).toBe('1')
    expect((screen.getByLabelText('Unidade') as HTMLSelectElement).value).toBe('kg')
    expect(screen.getByRole('button', { name: '4 de 5' }).getAttribute('aria-pressed')).toBe('true')

    type('Preço da embalagem', '1,35')
    save()

    expect(await screen.findByText('Oferta atualizada')).toBeTruthy()
    const [path, init] = writes(fetchMock)[0] ?? []
    expect(path).toBe('/api/offers/o1')
    expect(init?.method).toBe('PATCH')
    expect(JSON.parse(init?.body as string)).toMatchObject({ productId: 'p1', storeId: 's1', price: '1,35', quality: 4 })
    expect(onSaved).toHaveBeenCalledWith(updated, 'Oferta atualizada')
  })

  it('Cancelar chama onCancel', () => {
    const { onCancel } = renderForm()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))

    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})

describe('OfferForm: oferta que já existe', () => {
  const NOTICE = 'Já existe esta oferta (preço atual 1,29 €). Gravar atualiza o preço.'

  it('avisa, sem bloquear, quando loja, marca (outras maiúsculas) e tamanho coincidem', () => {
    mockFetch(() => json({}))
    renderForm()

    expect(screen.queryByText(NOTICE)).toBeNull()
    type('Marca', ' cigala ')
    expect(screen.queryByText(NOTICE)).toBeNull()
    type('Tamanho', '1000')
    type('Preço da embalagem', '1,19')
    expect(screen.getByRole('status').textContent).toBe(NOTICE)
    expect((screen.getByRole('button', { name: 'Guardar' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('o tamanho é comparado em unidade base (1000 g = 1 kg)', () => {
    mockFetch(() => json({}))
    renderForm()

    type('Marca', 'Cigala')
    type('Tamanho', '1000')

    expect(screen.getByText(NOTICE)).toBeTruthy()
    type('Tamanho', '500')
    expect(screen.queryByText(NOTICE)).toBeNull()
  })

  it('não avisa para outra loja ou outra marca', () => {
    mockFetch(() => json({}))
    renderForm()
    type('Marca', 'Bom Sucesso')
    type('Tamanho', '1000')
    expect(screen.getByText(NOTICE)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Loja'), { target: { value: 's2' } })
    expect(screen.queryByText(/Já existe esta oferta/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Loja'), { target: { value: 's1' } })
    expect(screen.getByText(NOTICE)).toBeTruthy()
    type('Marca', 'Outra')
    expect(screen.queryByText(/Já existe esta oferta/)).toBeNull()
  })

  it('ao editar uma oferta não mostra o aviso', () => {
    mockFetch(() => json({}))
    renderForm({ offer: existingOffer })

    expect(screen.queryByText(/Já existe esta oferta/)).toBeNull()
  })

  it('o registo rápido não envia observações vazias, para não apagar os detalhes guardados', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: false }, 200))
    renderForm()

    type('Marca', 'Cigala')
    type('Preço da embalagem', '1,19')
    type('Tamanho', '1')
    fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } })
    save()

    await screen.findByText('Oferta atualizada')
    const sent = JSON.parse(writes(fetchMock)[0]?.[1]?.body as string)
    expect(sent).not.toHaveProperty('notes')
    expect(sent).not.toHaveProperty('quality')
    expect(sent).not.toHaveProperty('nutrition')
  })

  it('envia as observações quando foram escritas', async () => {
    const fetchMock = mockFetch(() => json({ offer: existingOffer, created: true }, 201))
    renderForm()

    type('Marca', 'Nova')
    type('Preço da embalagem', '1,19')
    type('Tamanho', '1')
    fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } })
    fireEvent.change(screen.getByLabelText('Observações'), { target: { value: ' pacote azul ' } })
    save()

    await screen.findByText('Oferta criada')
    expect(JSON.parse(writes(fetchMock)[0]?.[1]?.body as string)).toMatchObject({ notes: 'pacote azul' })
  })
})
