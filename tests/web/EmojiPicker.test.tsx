import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmojiPicker } from '../../src/web/components/EmojiPicker'

afterEach(cleanup)

describe('EmojiPicker', () => {
  it('escolher da grelha chama onChange com o emoji', () => {
    const onChange = vi.fn()
    render(<EmojiPicker value={null} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Emoji 🥛' }))
    expect(onChange).toHaveBeenCalledWith('🥛')
  })

  it('texto inválido no campo mostra erro e não chama onChange; um emoji válido sim', () => {
    const onChange = vi.fn()
    render(<EmojiPicker value={null} onChange={onChange} />)
    const input = screen.getByLabelText('Outro emoji')
    fireEvent.change(input, { target: { value: 'leite' } })
    expect(screen.getByRole('alert').textContent).toBe('Escreva um único emoji.')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(input, { target: { value: '🇵🇹' } })
    expect(onChange).toHaveBeenCalledWith('🇵🇹')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('"Sem ícone" chama onChange(null)', () => {
    const onChange = vi.fn()
    render(<EmojiPicker value="🥛" onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sem ícone' }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('Sugerir chama suggest e preenche o resultado; sem sugestão avisa', async () => {
    const onChange = vi.fn()
    const suggest = vi.fn().mockResolvedValueOnce('🧀').mockResolvedValueOnce(null)
    render(<EmojiPicker value={null} onChange={onChange} suggest={suggest} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sugerir' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('🧀'))
    fireEvent.click(screen.getByRole('button', { name: 'Sugerir' }))
    await screen.findByText('Sem sugestão para este nome.')
  })

  it('Sugerir não aparece sem suggest', () => {
    render(<EmojiPicker value={null} onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Sugerir' })).toBeNull()
  })
})
