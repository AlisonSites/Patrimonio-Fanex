import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, NOTAS_FISCAIS_BUCKET, FOTOS_PATRIMONIO_BUCKET } from '../lib/supabaseClient.js'
import { patrimonioCodigo, formatCurrency, formatDate, todayISO } from '../lib/utils.js'
import Modal from '../components/Modal.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import FichaPatrimonio from '../components/FichaPatrimonio.jsx'
import FileCaptureField from '../components/FileCaptureField.jsx'
import SearchableSelect from '../components/SearchableSelect.jsx'
import { FaEdit, FaTrash, FaPaperclip, FaInbox, FaIdCard, FaCamera, FaImage, FaStar, FaTimes, FaChevronDown, FaPlus, FaLayerGroup } from 'react-icons/fa'
import { usePodeEditar } from '../lib/permissoes.js'

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100]
const MAX_FOTOS = 10
const MAX_LOTE = 200

// Campos que podem ter um valor diferente em cada item do cadastro em lote.
// Os demais campos do formulário são iguais para todos os itens.
const CAMPOS_LOTE = [
  { key: 'numero_serie', label: 'Nº de Série' },
  { key: 'nome', label: 'Nome' },
  { key: 'modelo', label: 'Modelo' },
  { key: 'valor_compra', label: 'Valor de Compra', type: 'number' },
  { key: 'valor_original', label: 'Valor Original', type: 'number' },
  { key: 'setor_id', label: 'Setor', type: 'setor' },
  { key: 'responsavel_id', label: 'Responsável', type: 'responsavel' },
  { key: 'observacao', label: 'Observação' },
]

function novoPathArquivo(nome) {
  const ext = nome.split('.').pop()
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`
}

// Fotos do patrimônio em ordem (a primeira é a principal). Registros antigos
// só têm a coluna "foto"; nesse caso ela vira uma lista de uma foto.
function fotosDoPatrimonio(row) {
  if (row?.fotos?.length) return row.fotos
  return row?.foto ? [row.foto] : []
}

const EMPTY_FORM = {
  modelo: '',
  nome: '',
  numero_serie: '',
  nota_fiscal_numero: '',
  nota_fiscal_arquivo: '',
  data_aquisicao: todayISO(),
  valor_original: '',
  valor_compra: '',
  vencimento_garantia: '',
  tipo_id: '',
  unidade_id: '',
  setor_id: '',
  responsavel_id: '',
  fornecedor_id: '',
  observacao: '',
  status: 'ativo',
}

export default function Patrimonio() {
  const podeEditar = usePodeEditar()
  const [rows, setRows] = useState([])
  const [tipos, setTipos] = useState([])
  const [unidades, setUnidades] = useState([])
  const [setores, setSetores] = useState([])
  const [responsaveis, setResponsaveis] = useState([])
  const [fornecedores, setFornecedores] = useState([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ativo')
  const [tipoFilter, setTipoFilter] = useState('todos')
  const [unidadeFilter, setUnidadeFilter] = useState('todos')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [novoArquivo, setNovoArquivo] = useState(null)
  // Fotos no formulário: { key, path } para as já salvas e { key, file, preview } para as novas
  const [fotosForm, setFotosForm] = useState([])
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(null)

  // Menu do botão "Novo Patrimônio" (individual ou em lote)
  const [menuNovoAberto, setMenuNovoAberto] = useState(false)
  const menuNovoRef = useRef(null)

  // Cadastro em lote: quantidade, campos que mudam por item e os valores de cada item
  const [lote, setLote] = useState(false)
  const [quantidadeLote, setQuantidadeLote] = useState(2)
  const [camposVariaveis, setCamposVariaveis] = useState(['numero_serie'])
  const [itensLote, setItensLote] = useState([])

  // URLs assinadas das miniaturas de foto exibidas na tabela (path -> url)
  const [thumbUrls, setThumbUrls] = useState({})

  // Ficha (modal com todas as informações do patrimônio)
  const [ficha, setFicha] = useState(null)
  const [fichaFotoUrls, setFichaFotoUrls] = useState([])
  const [fichaNotaUrl, setFichaNotaUrl] = useState(null)
  const [fichaConservacoes, setFichaConservacoes] = useState([])
  const [fichaMovimentacoes, setFichaMovimentacoes] = useState([])
  const [fichaQuebrados, setFichaQuebrados] = useState([])
  const [fichaHistoricoLoading, setFichaHistoricoLoading] = useState(false)

  async function loadAuxData() {
    const [t, u, s, r, f] = await Promise.all([
      supabase.from('tipos').select('*').eq('status', 'ativo').order('nome'),
      supabase.from('unidades').select('*').eq('status', 'ativo').order('nome'),
      supabase.from('setores').select('*, unidades(id,nome)').eq('status', 'ativo').order('nome'),
      supabase.from('responsaveis').select('*').eq('status', 'ativo').order('nome'),
      supabase.from('fornecedores').select('*').eq('status', 'ativo').order('nome'),
    ])
    setTipos(t.data || [])
    setUnidades(u.data || [])
    setSetores(s.data || [])
    setResponsaveis(r.data || [])
    setFornecedores(f.data || [])
  }

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase
      .from('patrimonios')
      .select(`*, tipos(id,nome), unidades(id,nome), setores(id,nome), responsaveis(id,nome), fornecedores(id,nome)`)
      .order('id', { ascending: false })
    if (err) setError(err.message)
    else setRows(data || [])
    setLoading(false)
  }

  useEffect(() => { load(); loadAuxData() }, [])

  // Fecha o menu do botão "Novo Patrimônio" ao clicar fora dele
  useEffect(() => {
    if (!menuNovoAberto) return
    function fechar(e) {
      if (!menuNovoRef.current?.contains(e.target)) setMenuNovoAberto(false)
    }
    document.addEventListener('mousedown', fechar)
    return () => document.removeEventListener('mousedown', fechar)
  }, [menuNovoAberto])

  function openNew(emLote = false) {
    setError('')
    setMenuNovoAberto(false)
    setForm(EMPTY_FORM)
    setNovoArquivo(null)
    limparFotosForm()
    setEditing(null)
    setLote(emLote)
    setQuantidadeLote(2)
    setCamposVariaveis(['numero_serie'])
    setItensLote([])
    setModalOpen(true)
  }

  // Marca/desmarca um campo variável, mantendo a ordem de CAMPOS_LOTE nas colunas
  function alternarCampoVariavel(key) {
    setCamposVariaveis((prev) => (
      prev.includes(key)
        ? prev.filter((k) => k !== key)
        : CAMPOS_LOTE.map((c) => c.key).filter((k) => k === key || prev.includes(k))
    ))
  }

  function setValorItem(index, campo, valor) {
    setItensLote((prev) => {
      const novo = [...prev]
      novo[index] = { ...novo[index], [campo]: valor }
      return novo
    })
  }

  // Colar uma lista (ex.: uma coluna do Excel) numa célula distribui as linhas
  // pelos itens a partir daquele, um valor por item.
  function handleColarItem(e, index, campo) {
    const linhas = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.trim())
    while (linhas.length && linhas[linhas.length - 1] === '') linhas.pop()
    if (linhas.length <= 1) return
    e.preventDefault()
    setItensLote((prev) => {
      const novo = [...prev]
      linhas.slice(0, quantidadeLote - index).forEach((valor, i) => {
        novo[index + i] = { ...novo[index + i], [campo]: valor }
      })
      return novo
    })
  }

  // Valores finais de cada item do lote: os campos marcados vêm da tabela
  // (item a item) e os demais vêm do formulário, iguais para todos.
  function valoresDosItensLote() {
    return Array.from({ length: quantidadeLote }, (_, i) => {
      const valores = { ...form }
      for (const campo of camposVariaveis) valores[campo] = itensLote[i]?.[campo] ?? ''
      return valores
    })
  }

  // No lote, os campos marcados como variáveis só aparecem na tabela por item
  function campoComum(key) {
    return !(lote && camposVariaveis.includes(key))
  }

  function openEdit(row) {
    setError('')
    setForm({
      modelo: row.modelo || '',
      nome: row.nome || '',
      numero_serie: row.numero_serie || '',
      nota_fiscal_numero: row.nota_fiscal_numero || '',
      nota_fiscal_arquivo: row.nota_fiscal_arquivo || '',
      data_aquisicao: row.data_aquisicao || '',
      valor_original: row.valor_original ?? '',
      valor_compra: row.valor_compra ?? '',
      vencimento_garantia: row.vencimento_garantia || '',
      tipo_id: row.tipo_id || '',
      unidade_id: row.unidade_id || '',
      setor_id: row.setor_id || '',
      responsavel_id: row.responsavel_id || '',
      fornecedor_id: row.fornecedor_id || '',
      observacao: row.observacao || '',
      status: row.status || 'ativo',
    })
    setNovoArquivo(null)
    limparFotosForm()
    const paths = fotosDoPatrimonio(row)
    setFotosForm(paths.map((path) => ({ key: path, path })))
    carregarThumbs(paths)
    setEditing(row)
    setLote(false)
    setModalOpen(true)
    setFicha(null)
  }

  function limparFotosForm() {
    fotosForm.forEach((f) => f.preview && URL.revokeObjectURL(f.preview))
    setFotosForm([])
  }

  function handleFotosChange(files) {
    const imagens = files.filter((f) => f.type.startsWith('image/'))
    const vagas = MAX_FOTOS - fotosForm.length
    if (imagens.length > vagas) setError(`Cada patrimônio pode ter no máximo ${MAX_FOTOS} fotos.`)
    const novas = imagens.slice(0, Math.max(0, vagas)).map((file) => ({
      key: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      preview: URL.createObjectURL(file),
    }))
    setFotosForm((prev) => [...prev, ...novas])
  }

  function removerFotoForm(key) {
    setFotosForm((prev) => {
      const foto = prev.find((f) => f.key === key)
      if (foto?.preview) URL.revokeObjectURL(foto.preview)
      return prev.filter((f) => f.key !== key)
    })
  }

  function tornarPrincipal(key) {
    setFotosForm((prev) => [prev.find((f) => f.key === key), ...prev.filter((f) => f.key !== key)])
  }

  function handleNotaFiscalChange(file) {
    setNovoArquivo(file || null)
  }

  // Setores filtrados pela unidade escolhida (opcional, mas ajuda a evitar erro de digitação)
  const setoresDaUnidade = useMemo(() => {
    if (!form.unidade_id) return setores
    return setores.filter((s) => String(s.unidade_id) === String(form.unidade_id))
  }, [setores, form.unidade_id])

  function montarPayload(valores, notaFiscalPath, fotos) {
    return {
      modelo: valores.modelo,
      nome: valores.nome,
      numero_serie: valores.numero_serie,
      nota_fiscal_numero: valores.nota_fiscal_numero,
      nota_fiscal_arquivo: notaFiscalPath || null,
      foto: fotos[0] || null,
      fotos,
      data_aquisicao: valores.data_aquisicao || null,
      valor_original: valores.valor_original === '' ? null : Number(valores.valor_original),
      valor_compra: valores.valor_compra === '' ? null : Number(valores.valor_compra),
      vencimento_garantia: valores.vencimento_garantia || null,
      tipo_id: valores.tipo_id || null,
      unidade_id: valores.unidade_id || null,
      setor_id: valores.setor_id || null,
      responsavel_id: valores.responsavel_id || null,
      fornecedor_id: valores.fornecedor_id || null,
      observacao: valores.observacao,
      status: valores.status || 'ativo',
    }
  }

  // Cada item do lote recebe sua própria cópia das fotos, para que remover a
  // foto de um patrimônio não apague a dos outros.
  async function copiarFotos(fotos, novasFotos) {
    const copias = []
    for (const path of fotos) {
      const destino = novoPathArquivo(path)
      const { error: copyErr } = await supabase.storage.from(FOTOS_PATRIMONIO_BUCKET).copy(path, destino)
      if (copyErr) {
        // Sem permissão de cópia no bucket: envia o arquivo de novo
        const original = novasFotos.find((f) => f.path === path)
        if (!original) throw copyErr
        const { error: uploadErr } = await supabase.storage
          .from(FOTOS_PATRIMONIO_BUCKET)
          .upload(destino, original.file, { upsert: false })
        if (uploadErr) throw uploadErr
      }
      copias.push(destino)
    }
    return copias
  }

  async function handleSave(e) {
    e.preventDefault()
    setError('')

    let itens = null
    if (lote) {
      if (!Number.isInteger(quantidadeLote) || quantidadeLote < 1 || quantidadeLote > MAX_LOTE) {
        setError(`Informe uma quantidade entre 1 e ${MAX_LOTE}.`)
        return
      }
      itens = valoresDosItensLote()
      const series = itens.map((v) => (v.numero_serie || '').trim()).filter(Boolean)
      const repetida = series.find((s, i) => series.indexOf(s) !== i)
      if (repetida) {
        setError(`O número de série "${repetida}" aparece em mais de um item do lote.`)
        return
      }
    }

    setSaving(true)
    let notaFiscalPath = form.nota_fiscal_arquivo

    try {
      if (novoArquivo) {
        const path = novoPathArquivo(novoArquivo.name)
        const { error: uploadErr } = await supabase.storage
          .from(NOTAS_FISCAIS_BUCKET)
          .upload(path, novoArquivo, { upsert: false })
        if (uploadErr) throw uploadErr
        notaFiscalPath = path
      }

      // Envia as fotos novas e monta a lista final, mantendo a ordem da tela
      const fotos = []
      const novasFotos = []
      for (const foto of fotosForm) {
        if (foto.path) { fotos.push(foto.path); continue }
        const path = novoPathArquivo(foto.file.name)
        const { error: uploadErr } = await supabase.storage
          .from(FOTOS_PATRIMONIO_BUCKET)
          .upload(path, foto.file, { upsert: false })
        if (uploadErr) throw uploadErr
        fotos.push(path)
        novasFotos.push({ path, file: foto.file })
      }

      let err
      if (editing) {
        ; ({ error: err } = await supabase.from('patrimonios').update(montarPayload(form, notaFiscalPath, fotos)).eq('id', editing.id))
      } else if (lote) {
        const payloads = []
        for (let i = 0; i < itens.length; i++) {
          const fotosItem = i === 0 ? fotos : await copiarFotos(fotos, novasFotos)
          payloads.push(montarPayload(itens[i], notaFiscalPath, fotosItem))
        }
        ; ({ error: err } = await supabase.from('patrimonios').insert(payloads))
      } else {
        ; ({ error: err } = await supabase.from('patrimonios').insert(montarPayload(form, notaFiscalPath, fotos)))
      }
      if (err) throw err

      // Apaga do storage as fotos que foram removidas no formulário
      const removidas = editing ? fotosDoPatrimonio(editing).filter((p) => !fotos.includes(p)) : []
      if (removidas.length) await supabase.storage.from(FOTOS_PATRIMONIO_BUCKET).remove(removidas)

      limparFotosForm()
      setModalOpen(false)
      load()
    } catch (err) {
      setError(err.message || 'Erro ao salvar patrimônio')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    const { error: err } = await supabase.from('patrimonios').delete().eq('id', deleting.id)
    if (err) { setError(err.message); setDeleting(null); return }
    setDeleting(null)
    load()
  }

  async function getArquivoUrl(bucket, path, expiresInSeconds = 60) {
    if (!path) return null
    const { data } = await supabase.storage.from(bucket).createSignedUrl(path, expiresInSeconds)
    return data?.signedUrl || null
  }

  // Gera as URLs assinadas das fotos que ainda não temos em cache,
  // para exibir as miniaturas na tabela e no formulário.
  async function carregarThumbs(paths) {
    const pathsFaltando = paths.filter((path) => path && !thumbUrls[path])
    if (pathsFaltando.length === 0) return

    const entradas = await Promise.all(
      pathsFaltando.map(async (path) => [path, await getArquivoUrl(FOTOS_PATRIMONIO_BUCKET, path, 3600)])
    )
    setThumbUrls((prev) => {
      const novo = { ...prev }
      for (const [path, url] of entradas) {
        if (url) novo[path] = url
      }
      return novo
    })
  }

  async function handleAbrirArquivo(path) {
    const url = await getArquivoUrl(NOTAS_FISCAIS_BUCKET, path)
    if (url) window.open(url, '_blank')
    else setError('Não foi possível abrir o arquivo da nota fiscal.')
  }

  async function handleAbrirFoto(path) {
    const url = await getArquivoUrl(FOTOS_PATRIMONIO_BUCKET, path)
    if (url) window.open(url, '_blank')
    else setError('Não foi possível abrir a foto do produto.')
  }

  async function openFicha(row) {
    setFicha(row)
    setFichaFotoUrls([])
    setFichaNotaUrl(null)
    setFichaConservacoes([])
    setFichaMovimentacoes([])
    setFichaQuebrados([])
    setFichaHistoricoLoading(true)

    const fotos = fotosDoPatrimonio(row)
    if (fotos.length) {
      Promise.all(fotos.map((path) => getArquivoUrl(FOTOS_PATRIMONIO_BUCKET, path, 3600)))
        .then((urls) => setFichaFotoUrls(urls.filter(Boolean)))
    }
    if (row.nota_fiscal_arquivo) {
      getArquivoUrl(NOTAS_FISCAIS_BUCKET, row.nota_fiscal_arquivo).then(setFichaNotaUrl)
    }

    const [consRes, movRes, quebRes] = await Promise.all([
      supabase
        .from('patrimonio_conservacoes')
        .select('*')
        .eq('patrimonio_id', row.id)
        .order('data', { ascending: false }),
      supabase
        .from('patrimonio_movimentacoes')
        .select('*, unidade_origem:unidade_origem_id(id,nome), setor_origem:setor_origem_id(id,nome), unidade_destino:unidade_destino_id(id,nome), setor_destino:setor_destino_id(id,nome)')
        .eq('patrimonio_id', row.id)
        .order('data', { ascending: false }),
      supabase
        .from('patrimonio_quebrados')
        .select('*')
        .eq('patrimonio_id', row.id)
        .order('data', { ascending: false }),
    ])
    setFichaConservacoes(consRes.data || [])
    setFichaMovimentacoes(movRes.data || [])
    setFichaQuebrados(quebRes.data || [])
    setFichaHistoricoLoading(false)
  }

  function handleFichaEditar(row) {
    setFicha(null)
    openEdit(row)
  }

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      const matchesSearch = search
        ? [r.foto, r.nome, r.modelo, r.numero_serie, r.nota_fiscal_numero]
          .some((v) => (v || '').toLowerCase().includes(search.toLowerCase()))
        : true
      const matchesStatus = statusFilter === 'todos' ? true : r.status === statusFilter
      const matchesTipo = tipoFilter === 'todos' ? true : String(r.tipo_id) === String(tipoFilter)
      const matchesUnidade = unidadeFilter === 'todos' ? true : String(r.unidade_id) === String(unidadeFilter)
      return matchesSearch && matchesStatus && matchesTipo && matchesUnidade
    })
  }, [rows, search, statusFilter, tipoFilter, unidadeFilter])

  // Volta para a primeira página quando os filtros mudam
  useEffect(() => { setPage(1) }, [search, statusFilter, tipoFilter, unidadeFilter, pageSize])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const currentPage = Math.min(page, totalPages)
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filtered, currentPage, pageSize]
  )

  // Miniaturas (foto principal) da página atual da tabela
  useEffect(() => {
    carregarThumbs(paginated.map((r) => r.foto))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paginated])

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}

      <div className="card">
        <div className="card-header">
          <div className="toolbar">
            <input className="search-input" placeholder="Buscar por nome, modelo, série..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <SearchableSelect
              variant="filter"
              value={tipoFilter}
              onChange={setTipoFilter}
              options={[
                { value: 'todos', label: 'Todos os tipos' },
                ...tipos.map((t) => ({ value: t.id, label: t.nome })),
              ]}
            />
            <SearchableSelect
              variant="filter"
              value={unidadeFilter}
              onChange={setUnidadeFilter}
              options={[
                { value: 'todos', label: 'Todas as unidades' },
                ...unidades.map((u) => ({ value: u.id, label: u.nome })),
              ]}
            />
            <select className="filter-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="todos">Todos os status</option>
              <option value="ativo">Ativo</option>
              <option value="inativo">Inativo</option>
            </select>
          </div>
          {podeEditar && (
            <div className="dropdown" ref={menuNovoRef}>
              <button
                className="btn btn-primary"
                onClick={() => setMenuNovoAberto((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuNovoAberto}
              >
                + Novo Patrimônio <FaChevronDown size={11} />
              </button>
              {menuNovoAberto && (
                <div className="dropdown-menu" role="menu">
                  <button className="dropdown-item" role="menuitem" onClick={() => openNew(false)}>
                    <FaPlus />
                    <span><strong>Cadastro individual</strong><small>Um patrimônio por vez</small></span>
                  </button>
                  <button className="dropdown-item" role="menuitem" onClick={() => openNew(true)}>
                    <FaLayerGroup />
                    <span><strong>Cadastro em lote</strong><small>Vários itens de uma vez</small></span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="loading-state">Carregando...</div>
          ) : filtered.length === 0 ? (
            <div className="empty-state"><div className="icon"><FaInbox /></div>Nenhum patrimônio encontrado.</div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th><th>Foto</th><th>Nome</th><th>Modelo</th><th>Nº Série</th><th>Tipo</th>
                  <th>Unidade</th><th>Setor</th><th>Responsável</th><th>Valor Compra</th>
                  <th>Aquisição</th><th>Garantia até</th><th>Status</th><th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((row) => (
                  <tr key={row.id}>
                    <td>{patrimonioCodigo(row.id)}</td>
                    <td>
                      <div className="foto-tabela-wrap">
                      {row.foto ? (
                        thumbUrls[row.foto] ? (
                          <img
                            src={thumbUrls[row.foto]}
                            alt=""
                            className="foto-tabela-patrimonio"
                            onClick={() => handleAbrirFoto(row.foto)}
                            style={{ cursor: 'pointer' }}
                            title="Clique para ampliar"
                          />
                        ) : (
                          <div className="foto-tabela-patrimonio foto-tabela-patrimonio-loading" />
                        )
                      ) : (
                        <div className="foto-tabela-patrimonio foto-tabela-patrimonio-placeholder"><FaImage /></div>
                      )}
                      {fotosDoPatrimonio(row).length > 1 && (
                        <span className="foto-tabela-contador" title={`${fotosDoPatrimonio(row).length} fotos`}>
                          +{fotosDoPatrimonio(row).length - 1}
                        </span>
                      )}
                      </div>
                    </td>
                    <td>{row.nome}</td>
                    <td>{row.modelo}</td>
                    <td>{row.numero_serie}</td>
                    <td>{row.tipos?.nome || '-'}</td>
                    <td>{row.unidades?.nome || '-'}</td>
                    <td>{row.setores?.nome || '-'}</td>
                    <td>{row.responsaveis?.nome || '-'}</td>
                    <td>{formatCurrency(row.valor_compra)}</td>
                    <td>{formatDate(row.data_aquisicao)}</td>
                    <td>{formatDate(row.vencimento_garantia)}</td>
                    <td><StatusBadge status={row.status} /></td>
                    <td>
                      <div className="row-actions">
                        <button className="icon-btn" title="Ver ficha" onClick={() => openFicha(row)}><FaIdCard /></button>
                        {row.nota_fiscal_arquivo && (
                          <button className="icon-btn" title="Ver nota fiscal" onClick={() => handleAbrirArquivo(row.nota_fiscal_arquivo)}><FaPaperclip /></button>
                        )}
                        {row.foto && (
                          <button className="icon-btn" title="Ver foto do produto" onClick={() => handleAbrirFoto(row.foto)}><FaImage /></button>
                        )}
                        {podeEditar && <button className="icon-btn" title="Editar" onClick={() => openEdit(row)}><FaEdit /></button>}
                        {podeEditar && <button className="icon-btn danger" title="Excluir" onClick={() => setDeleting(row)}><FaTrash /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="pagination">
          <span>
            {filtered.length === 0
              ? '0 registro(s)'
              : `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filtered.length)} de ${filtered.length} registro(s)`}
          </span>
          <div className="pagination-controls">
            <select className="filter-select" value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))}>
              {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n} por página</option>)}
            </select>
            <button className="btn btn-secondary" onClick={() => setPage(1)} disabled={currentPage === 1}>«</button>
            <button className="btn btn-secondary" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1}>‹ Anterior</button>
            <span>Página {currentPage} de {totalPages}</span>
            <button className="btn btn-secondary" onClick={() => setPage(currentPage + 1)} disabled={currentPage === totalPages}>Próxima ›</button>
            <button className="btn btn-secondary" onClick={() => setPage(totalPages)} disabled={currentPage === totalPages}>»</button>
          </div>
        </div>
      </div>

      {modalOpen && (
        <Modal
          error={error}
          title={editing ? 'Editar Patrimônio' : lote ? 'Novo Patrimônio em Lote' : 'Novo Patrimônio'}
          onClose={() => setModalOpen(false)}
          maxWidth={lote ? 960 : 760}
          footer={
            <>
              <button className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancelar</button>
              <button className="btn btn-primary" form="patrimonio-form" type="submit" disabled={saving}>
                {saving ? 'Salvando...' : lote ? `Salvar ${quantidadeLote || 0} patrimônio(s)` : 'Salvar'}
              </button>
            </>
          }
        >
          <form id="patrimonio-form" className="form-grid" onSubmit={handleSave}>
            {lote ? (
              <>
                <div className="field">
                  <label>Quantidade de itens</label>
                  <input
                    type="number"
                    min="1"
                    max={MAX_LOTE}
                    value={quantidadeLote || ''}
                    onChange={(e) => setQuantidadeLote(e.target.value === '' ? 0 : Math.min(MAX_LOTE, Math.max(0, Math.floor(Number(e.target.value)))))}
                  />
                </div>
                <div className="field">
                  <label>ID do Patrimônio</label>
                  <div className="field-readonly">Um ID para cada item, gerado ao salvar</div>
                </div>

                <div className="field full">
                  <label>O que muda de um item para outro?</label>
                  <div className="checkbox-group">
                    {CAMPOS_LOTE.map((c) => (
                      <label key={c.key} className={`checkbox-chip ${camposVariaveis.includes(c.key) ? 'ativo' : ''}`}>
                        <input
                          type="checkbox"
                          checked={camposVariaveis.includes(c.key)}
                          onChange={() => alternarCampoVariavel(c.key)}
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                  <small className="hint">
                    Os campos marcados são preenchidos item a item na tabela abaixo. Os demais campos do formulário valem para todos os itens.
                  </small>
                </div>

                {camposVariaveis.length > 0 && quantidadeLote > 0 && (
                  <div className="field full">
                    <label>Valores por item</label>
                    <div className="lote-tabela-wrap">
                      <table className="data-table lote-tabela">
                        <thead>
                          <tr>
                            <th>#</th>
                            {camposVariaveis.map((key) => (
                              <th key={key}>{CAMPOS_LOTE.find((c) => c.key === key).label}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {Array.from({ length: quantidadeLote }, (_, i) => (
                            <tr key={i}>
                              <td>{i + 1}</td>
                              {camposVariaveis.map((key) => {
                                const campo = CAMPOS_LOTE.find((c) => c.key === key)
                                const valor = itensLote[i]?.[key] ?? ''
                                if (campo.type === 'setor' || campo.type === 'responsavel') {
                                  const lista = campo.type === 'setor' ? setoresDaUnidade : responsaveis
                                  return (
                                    <td key={key}>
                                      <select value={valor} onChange={(e) => setValorItem(i, key, e.target.value)}>
                                        <option value="">— Selecione —</option>
                                        {lista.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
                                      </select>
                                    </td>
                                  )
                                }
                                return (
                                  <td key={key}>
                                    <input
                                      type={campo.type === 'number' ? 'number' : 'text'}
                                      step={campo.type === 'number' ? '0.01' : undefined}
                                      min={campo.type === 'number' ? '0' : undefined}
                                      value={valor}
                                      onChange={(e) => setValorItem(i, key, e.target.value)}
                                      onPaste={campo.type === 'number' ? undefined : (e) => handleColarItem(e, i, key)}
                                    />
                                  </td>
                                )
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <small className="hint">
                      Dica: copie uma coluna do Excel (ex.: os números de série) e cole na primeira linha para preencher todas de uma vez.
                    </small>
                  </div>
                )}

                <div className="field full">
                  <div className="lote-divisor">Valores comuns a todos os itens</div>
                </div>
              </>
            ) : (
              <div className="field full">
                <label>ID do Patrimônio</label>
                <div className="field-readonly">
                  {editing ? patrimonioCodigo(editing.id) : 'Gerado automaticamente ao salvar'}
                </div>
              </div>
            )}

            <div className="field full">
              <label>Fotos do Produto (opcional, até {MAX_FOTOS})</label>
              <div className="fotos-form">
                {fotosForm.length === 0 && (
                  <div className="photo-upload-preview">
                    <div className="photo-upload-placeholder"><FaCamera size={20} /><span>Sem foto</span></div>
                  </div>
                )}
                {fotosForm.map((foto, i) => {
                  const src = foto.preview || thumbUrls[foto.path]
                  return (
                    <div key={foto.key} className={`photo-upload-preview fotos-form-item ${i === 0 ? 'principal' : ''}`}>
                      {src ? <img src={src} alt="" /> : <div className="foto-tabela-patrimonio-loading fotos-form-loading" />}
                      {i === 0 ? (
                        <span className="fotos-form-tag">Principal</span>
                      ) : (
                        <button type="button" className="fotos-form-btn fotos-form-estrela" title="Tornar foto principal" onClick={() => tornarPrincipal(foto.key)}>
                          <FaStar />
                        </button>
                      )}
                      <button type="button" className="fotos-form-btn fotos-form-remover" title="Remover foto" onClick={() => removerFotoForm(foto.key)}>
                        <FaTimes />
                      </button>
                    </div>
                  )
                })}
              </div>
              {fotosForm.length < MAX_FOTOS && (
                <FileCaptureField
                  accept="image/*"
                  multiple
                  cameraLabel="Tirar Foto"
                  uploadLabel="Enviar da Galeria"
                  onChange={handleFotosChange}
                />
              )}
            </div>

            {campoComum('nome') && (
              <div className="field">
                <label>Nome do Patrimônio</label>
                <input  value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} />
              </div>
            )}
            {campoComum('modelo') && (
              <div className="field">
                <label>Modelo do Patrimônio</label>
                <input  value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value })} />
              </div>
            )}

            {campoComum('numero_serie') && (
              <div className="field">
                <label>Número de Série</label>
                <input  value={form.numero_serie} onChange={(e) => setForm({ ...form, numero_serie: e.target.value })} />
              </div>
            )}
            <div className="field">
              <label>Número da Nota Fiscal</label>
              <input value={form.nota_fiscal_numero} onChange={(e) => setForm({ ...form, nota_fiscal_numero: e.target.value })} />
            </div>

            <div className="field full">
              <label>Arquivo da Nota Fiscal (opcional)</label>
              <div className="file-field">
                <FileCaptureField
                  accept=".pdf,.png,.jpg,.jpeg"
                  cameraAccept="image/*"
                  cameraLabel="Tirar Foto da Nota"
                  uploadLabel="Enviar Arquivo (PDF/Imagem)"
                  onChange={handleNotaFiscalChange}
                />
                {novoArquivo && (
                  <span className="file-chip"><FaPaperclip /> {novoArquivo.name}</span>
                )}
                {form.nota_fiscal_arquivo && !novoArquivo && (
                  <span className="file-chip"><FaPaperclip /> Arquivo já anexado — envie um novo para substituir</span>
                )}
              </div>
            </div>

            <div className="field">
              <label>Data de Aquisição</label>
              <input  type="date" value={form.data_aquisicao} onChange={(e) => setForm({ ...form, data_aquisicao: e.target.value })} />
            </div>
            <div className="field">
              <label>Vencimento da Garantia</label>
              <input type="date" value={form.vencimento_garantia} onChange={(e) => setForm({ ...form, vencimento_garantia: e.target.value })} />
            </div>

            {campoComum('valor_original') && (
              <div className="field">
                <label>Valor Original</label>
                <input type="number" step="0.01" min="0" value={form.valor_original} onChange={(e) => setForm({ ...form, valor_original: e.target.value })} />
              </div>
            )}
            {campoComum('valor_compra') && (
              <div className="field">
                <label>Valor de Compra</label>
                <input type="number" step="0.01" min="0" value={form.valor_compra} onChange={(e) => setForm({ ...form, valor_compra: e.target.value })} />
              </div>
            )}

            <div className="field">
              <label>Tipo</label>
              <SearchableSelect
                value={form.tipo_id}
                onChange={(v) => setForm({ ...form, tipo_id: v })}
                placeholder="Selecione o tipo"
                options={tipos.map((t) => ({ value: t.id, label: t.nome }))}
              />
            </div>
            <div className="field">
              <label>Fornecedor</label>
              <SearchableSelect
                value={form.fornecedor_id}
                onChange={(v) => setForm({ ...form, fornecedor_id: v })}
                placeholder="Selecione o fornecedor"
                options={[
                  { value: '', label: '— Nenhum —' },
                  ...fornecedores.map((f) => ({ value: f.id, label: f.nome })),
                ]}
              />
            </div>

            <div className="field">
              <label>Unidade</label>
              <SearchableSelect
                value={form.unidade_id}
                onChange={(v) => {
                  setForm({ ...form, unidade_id: v, setor_id: '' })
                  // Os setores escolhidos por item podem não pertencer à nova unidade
                  setItensLote((prev) => prev.map((item) => (item ? { ...item, setor_id: '' } : item)))
                }}
                placeholder="Selecione a unidade"
                options={unidades.map((u) => ({ value: u.id, label: u.nome }))}
              />
            </div>
            {campoComum('setor_id') && (
              <div className="field">
                <label>Setor</label>
                <SearchableSelect
                  value={form.setor_id}
                  onChange={(v) => setForm({ ...form, setor_id: v })}
                  placeholder="Selecione o setor"
                  options={setoresDaUnidade.map((s) => ({ value: s.id, label: s.nome }))}
                />
              </div>
            )}

            {campoComum('responsavel_id') && (
              <div className="field full">
                <label>Responsável</label>
                <SearchableSelect
                  value={form.responsavel_id}
                  onChange={(v) => setForm({ ...form, responsavel_id: v })}
                  placeholder="Selecione o responsável"
                  options={responsaveis.map((r) => ({ value: r.id, label: r.nome }))}
                />
              </div>
            )}

            {campoComum('observacao') && (
              <div className="field full">
                <label>Observação</label>
                <textarea value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
              </div>
            )}

            <div className="field full">
              <label>Status</label>
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option value="ativo">Ativo</option>
                <option value="inativo">Inativo</option>
              </select>
            </div>
          </form>
        </Modal>
      )}

      {ficha && (
        <FichaPatrimonio
          patrimonio={ficha}
          fotoUrls={fichaFotoUrls}
          notaFiscalUrl={fichaNotaUrl}
          conservacoes={fichaConservacoes}
          movimentacoes={fichaMovimentacoes}
          quebrados={fichaQuebrados}
          historicoLoading={fichaHistoricoLoading}
          onClose={() => setFicha(null)}
          onEdit={podeEditar ? handleFichaEditar : null}
          onAbrirNotaFiscal={handleAbrirArquivo}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Excluir Patrimônio"
          message="Tem certeza que deseja excluir este patrimônio? Essa ação não pode ser desfeita."
          onCancel={() => setDeleting(null)}
          onConfirm={handleDelete}
          danger
        />
      )}
    </div>
  )
}