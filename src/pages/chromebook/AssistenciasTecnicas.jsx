import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabaseClient.js'
import { codigoGenerico, emailValido, formatarCnpj, formatarTelefone, normalizarTexto } from '../../lib/utils.js'
import { usePodeEditar } from '../../lib/permissoes.js'
import Modal from '../../components/Modal.jsx'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import StatusBadge from '../../components/StatusBadge.jsx'
import { FaEdit, FaTrash, FaWrench } from 'react-icons/fa'

const EMPTY_FORM = {
  nome: '',
  cnpj: '',
  contato: '',
  telefone: '',
  email: '',
  cidade: '',
  observacao: '',
  status: 'ativo',
}

const codigo = (id) => codigoGenerico('AST', id)

export default function AssistenciasTecnicas() {
  const podeEditar = usePodeEditar()
  const [rows, setRows] = useState([])
  const [totais, setTotais] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)

  async function load() {
    setLoading(true)
    setError('')
    const [astRes, manRes] = await Promise.all([
      supabase.from('assistencias_tecnicas').select('*').order('nome'),
      supabase.from('manutencoes').select('assistencia_id,status').not('assistencia_id', 'is', null),
    ])
    if (astRes.error) {
      setError(
        astRes.error.message.includes('assistencias_tecnicas')
          ? 'A tabela de assistências técnicas ainda não existe. Execute o script supabase_assistencias_tecnicas.sql no Supabase.'
          : astRes.error.message
      )
    } else {
      setRows(astRes.data || [])
    }
    // Quantas manutenções cada assistência tem (total e em aberto)
    const contagem = {}
    for (const m of manRes.data || []) {
      const c = (contagem[m.assistencia_id] ||= { total: 0, abertas: 0 })
      c.total++
      if (m.status !== 'finalizado') c.abertas++
    }
    setTotais(contagem)
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  function openNew() {
    setError('')
    setForm(EMPTY_FORM)
    setEditing(null)
    setModalOpen(true)
  }

  function openEdit(row) {
    setError('')
    setForm({
      nome: row.nome || '',
      cnpj: formatarCnpj(row.cnpj),
      contato: row.contato || '',
      telefone: formatarTelefone(row.telefone),
      email: row.email || '',
      cidade: row.cidade || '',
      observacao: row.observacao || '',
      status: row.status || 'ativo',
    })
    setEditing(row)
    setModalOpen(true)
  }

  async function handleSave(e) {
    e.preventDefault()
    setError('')
    if (!form.nome.trim()) { setError('Informe o nome da assistência técnica.'); return }
    const cnpj = form.cnpj.replace(/\D/g, '')
    if (cnpj && cnpj.length !== 14) { setError('O CNPJ deve ter 14 dígitos.'); return }
    const telefone = form.telefone.replace(/\D/g, '')
    if (telefone && telefone.length < 10) { setError('Informe um telefone válido, com DDD.'); return }
    const email = form.email.trim().toLowerCase()
    if (email && !emailValido(email)) { setError('Informe um e-mail válido.'); return }

    setSaving(true)
    const payload = {
      nome: form.nome.trim(),
      cnpj: cnpj || null,
      contato: form.contato.trim() || null,
      telefone: telefone || null,
      email: email || null,
      cidade: form.cidade.trim() || null,
      observacao: form.observacao.trim() || null,
      status: form.status || 'ativo',
    }
    let err
    if (editing) {
      ;({ error: err } = await supabase.from('assistencias_tecnicas').update(payload).eq('id', editing.id))
    } else {
      ;({ error: err } = await supabase.from('assistencias_tecnicas').insert(payload))
    }
    setSaving(false)
    if (err) { setError(err.message); return }
    setModalOpen(false)
    load()
  }

  async function handleDelete() {
    const { error: err } = await supabase.from('assistencias_tecnicas').delete().eq('id', deleting.id)
    if (err) { setError(err.message); setDeleting(null); return }
    setDeleting(null)
    load()
  }

  const filtered = useMemo(() => {
    const termo = normalizarTexto(search)
    const digitos = search.replace(/\D/g, '')
    return rows.filter((r) => {
      const matchesSearch = termo
        ? [r.nome, r.contato, r.cidade, r.email].some((v) => normalizarTexto(v).includes(termo)) ||
          (digitos !== '' && [r.cnpj, r.telefone].some((v) => (v || '').includes(digitos)))
        : true
      const matchesStatus = statusFilter === 'todos' ? true : r.status === statusFilter
      return matchesSearch && matchesStatus
    })
  }, [rows, search, statusFilter])

  const totalDeletando = deleting ? totais[deleting.id]?.total || 0 : 0

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div className="toolbar">
            <input className="search-input" placeholder="Buscar por nome, CNPJ, cidade, contato..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="todos">Todos os status</option>
              <option value="ativo">Ativo</option>
              <option value="inativo">Inativo</option>
            </select>
          </div>
          {podeEditar && <button className="btn btn-primary" onClick={openNew}>+ Nova Assistência</button>}
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Carregando...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state"><div className="icon"><FaWrench /></div>Nenhuma assistência técnica encontrada.</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th><th>Nome</th><th>CNPJ</th><th>Contato</th><th>Telefone</th><th>E-mail</th>
                  <th>Cidade</th><th>Manutenções</th><th>Status</th><th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => {
                  const t = totais[row.id]
                  return (
                    <tr key={row.id}>
                      <td>{codigo(row.id)}</td>
                      <td><strong>{row.nome}</strong></td>
                      <td>{row.cnpj ? formatarCnpj(row.cnpj) : '-'}</td>
                      <td>{row.contato || '-'}</td>
                      <td>{row.telefone ? formatarTelefone(row.telefone) : '-'}</td>
                      <td>{row.email || '-'}</td>
                      <td>{row.cidade || '-'}</td>
                      <td>
                        {t ? t.total : 0}
                        {t?.abertas > 0 && <div className="cell-sub">{t.abertas} em aberto</div>}
                      </td>
                      <td><StatusBadge status={row.status} /></td>
                      <td>
                        <div className="row-actions">
                          {podeEditar && <button className="icon-btn" title="Editar" onClick={() => openEdit(row)}><FaEdit /></button>}
                          {podeEditar && <button className="icon-btn danger" title="Excluir" onClick={() => setDeleting(row)}><FaTrash /></button>}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
        <div className="pagination"><span>{filtered.length} registro(s)</span></div>
      </div>

      {modalOpen && (
        <Modal
          error={error}
          title={editing ? `Editar Assistência — ${codigo(editing.id)}` : 'Nova Assistência Técnica'}
          onClose={() => setModalOpen(false)}
          maxWidth={720}
          footer={
            <>
              <button className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancelar</button>
              <button className="btn btn-primary" form="assistencia-form" type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
            </>
          }
        >
          <form id="assistencia-form" className="form-grid" onSubmit={handleSave}>
            <div className="field full">
              <label>Nome *</label>
              <input required value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
            </div>
            <div className="field">
              <label>CNPJ</label>
              <input
                inputMode="numeric"
                maxLength={18}
                placeholder="00.000.000/0000-00"
                value={form.cnpj}
                onChange={(e) => setForm({ ...form, cnpj: formatarCnpj(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Pessoa de contato</label>
              <input value={form.contato} onChange={(e) => setForm({ ...form, contato: e.target.value })} />
            </div>
            <div className="field">
              <label>Telefone</label>
              <input
                inputMode="numeric"
                maxLength={15}
                placeholder="(00) 00000-0000"
                value={form.telefone}
                onChange={(e) => setForm({ ...form, telefone: formatarTelefone(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>E-mail</label>
              <input type="email" placeholder="contato@exemplo.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="field">
              <label>Cidade</label>
              <input value={form.cidade} onChange={(e) => setForm({ ...form, cidade: e.target.value })} />
            </div>
            <div className="field">
              <label>Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="ativo">Ativo</option>
                <option value="inativo">Inativo</option>
              </select>
            </div>
            <div className="field full">
              <label>Observação</label>
              <textarea value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </div>
          </form>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Excluir Assistência Técnica"
          message={
            totalDeletando > 0
              ? `A assistência "${deleting.nome}" está em ${totalDeletando} manutenção(ões). Se excluir, essas manutenções ficam sem assistência. Para manter o histórico, prefira marcá-la como inativa. Excluir mesmo assim?`
              : `Tem certeza que deseja excluir a assistência "${deleting.nome}"? Essa ação não pode ser desfeita.`
          }
          onCancel={() => setDeleting(null)}
          onConfirm={handleDelete}
          danger
        />
      )}
    </div>
  )
}
