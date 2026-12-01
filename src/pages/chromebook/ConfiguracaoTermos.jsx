import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabaseClient.js'
import { usePodeEditar, useUsuario } from '../../lib/permissoes.js'
import {
  TIPOS_TERMO, VARIAVEIS, configPadrao, dadosExemplo, gerarTermoPDF, mesclarConfig,
} from '../../lib/termos.js'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'
import { FaSave, FaUndo, FaDownload } from 'react-icons/fa'

const TIPOS = Object.keys(TIPOS_TERMO)

// Reduz a imagem enviada (máx. 600px) e converte para PNG, para caber na configuração
function prepararLogo(arquivo) {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader()
    leitor.onload = () => {
      const img = new Image()
      img.onload = () => {
        const escala = Math.min(1, 600 / Math.max(img.naturalWidth, img.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.naturalWidth * escala)
        canvas.height = Math.round(img.naturalHeight * escala)
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/png'))
      }
      img.onerror = () => reject(new Error('Não foi possível ler a imagem.'))
      img.src = leitor.result
    }
    leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'))
    leitor.readAsDataURL(arquivo)
  })
}

function CampoTexto({ valor, onValor, registrar, disabled, label, hint, multiline, rows = 3, placeholder }) {
  const props = {
    value: valor ?? '',
    disabled,
    placeholder,
    onChange: (e) => onValor(e.target.value),
    onFocus: (e) => registrar(e, onValor),
  }
  return (
    <div className="field full">
      <label>{label}</label>
      {multiline ? <textarea rows={rows} {...props} /> : <input {...props} />}
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  )
}

export default function ConfiguracaoTermos() {
  const podeEditar = usePodeEditar()
  const usuario = useUsuario()
  const [tipo, setTipo] = useState('entrega')
  const [configs, setConfigs] = useState(() => Object.fromEntries(TIPOS.map((t) => [t, configPadrao(t)])))
  const [salvas, setSalvas] = useState({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [ok, setOk] = useState('')
  const [saving, setSaving] = useState(false)
  const [restaurando, setRestaurando] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [copiado, setCopiado] = useState('')
  const ultimoCampo = useRef(null)

  const cfg = configs[tipo]
  const alterado = JSON.stringify(cfg) !== JSON.stringify(salvas[tipo] || configPadrao(tipo))

  async function load() {
    setLoading(true)
    setError('')
    const { data, error: err } = await supabase.from('termos_config').select('tipo, config')
    if (err) {
      setError(
        err.message.includes('termos_config')
          ? 'A tabela de configuração de termos ainda não existe. Execute o script supabase_termos.sql no Supabase. Até lá, os termos usam o modelo padrão.'
          : err.message
      )
    } else {
      const lidas = Object.fromEntries(TIPOS.map((t) => [t, mesclarConfig(t, data.find((d) => d.tipo === t)?.config)]))
      setConfigs(lidas)
      setSalvas(lidas)
    }
    setLoading(false)
  }

  useEffect(() => { load() }, [])

  // Pré-visualização: gera o PDF real com dados de exemplo (com pequeno atraso enquanto digita)
  useEffect(() => {
    let cancelado = false
    let url = ''
    const timer = setTimeout(async () => {
      try {
        const doc = await gerarTermoPDF(tipo, cfg, dadosExemplo(tipo))
        if (cancelado) return
        url = doc.output('bloburl')
        setPreviewUrl(url)
      } catch (e) {
        console.error(e)
      }
    }, 450)
    return () => {
      cancelado = true
      clearTimeout(timer)
      if (url) setTimeout(() => URL.revokeObjectURL(url), 2000)
    }
  }, [tipo, cfg])

  function set(campo, valor) {
    setOk('')
    setConfigs((atual) => ({ ...atual, [tipo]: { ...atual[tipo], [campo]: valor } }))
  }

  function setAssinatura(chave, campo, valor) {
    setOk('')
    setConfigs((atual) => ({
      ...atual,
      [tipo]: {
        ...atual[tipo],
        assinaturas: atual[tipo].assinaturas.map((a) => (a.chave === chave ? { ...a, [campo]: valor } : a)),
      },
    }))
  }

  // Lembra o último campo de texto usado, para inserir variáveis no lugar do cursor
  function registrarCampo(e, aplicar) {
    ultimoCampo.current = { el: e.target, aplicar }
  }

  function inserirVariavel(chave) {
    const marcador = `{${chave}}`
    const alvo = ultimoCampo.current
    if (alvo?.el && document.body.contains(alvo.el)) {
      const { el, aplicar } = alvo
      const inicio = el.selectionStart ?? el.value.length
      const fim = el.selectionEnd ?? el.value.length
      aplicar(el.value.slice(0, inicio) + marcador + el.value.slice(fim))
      requestAnimationFrame(() => {
        el.focus()
        el.setSelectionRange(inicio + marcador.length, inicio + marcador.length)
      })
      return
    }
    navigator.clipboard?.writeText(marcador)
    setCopiado(chave)
    setTimeout(() => setCopiado(''), 1500)
  }

  async function handleLogo(e) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    try {
      const dataUrl = await prepararLogo(arquivo)
      setConfigs((atual) => ({ ...atual, [tipo]: { ...atual[tipo], logo: 'personalizado', logo_personalizado: dataUrl } }))
    } catch (err) {
      setError(err.message)
    }
  }

  async function handleSave() {
    setSaving(true)
    setError('')
    setOk('')
    const { error: err } = await supabase.from('termos_config').upsert({
      tipo,
      config: cfg,
      atualizado_por: usuario?.nome || null,
      updated_at: new Date().toISOString(),
    })
    setSaving(false)
    if (err) {
      setError(err.message.includes('termos_config') ? 'Execute o script supabase_termos.sql no Supabase antes de salvar.' : err.message)
      return
    }
    setSalvas((atual) => ({ ...atual, [tipo]: cfg }))
    setOk(`${TIPOS_TERMO[tipo].label} salvo.`)
  }

  // Copia a aparência (cabeçalho, cores, logo, assinaturas, rodapé) deste termo para os outros dois
  function copiarVisualParaTodos() {
    const campos = ['estilo_cabecalho', 'instituicao', 'instituicao_info', 'logo', 'logo_personalizado', 'cor_principal',
      'cor_destaque', 'fonte_tamanho', 'justificar', 'cidade', 'mostrar_local_data', 'assinaturas', 'rodape', 'vias']
    setConfigs((atual) => {
      const novo = { ...atual }
      TIPOS.filter((t) => t !== tipo).forEach((t) => {
        novo[t] = { ...atual[t], ...Object.fromEntries(campos.map((c) => [c, atual[tipo][c]])) }
      })
      return novo
    })
    setOk('Cabeçalho, cores, assinaturas e rodapé copiados para os outros termos. Salve cada um para confirmar.')
  }

  async function baixarExemplo() {
    const doc = await gerarTermoPDF(tipo, cfg, dadosExemplo(tipo))
    doc.save(`exemplo-${tipo}.pdf`)
  }

  const desabilitado = !podeEditar

  function campoProps(campo) {
    return { valor: cfg[campo], onValor: (v) => set(campo, v), registrar: registrarCampo, disabled: desabilitado }
  }

  return (
    <div>
      {error && <div className="alert alert-error">{error}</div>}
      {ok && <div className="alert alert-success">{ok}</div>}

      <div className="tabs">
        {TIPOS.map((t) => (
          <button key={t} className={`tab-btn ${tipo === t ? 'active' : ''}`} onClick={() => { ultimoCampo.current = null; setTipo(t) }}>
            {TIPOS_TERMO[t].label}
          </button>
        ))}
      </div>

      <div className="termos-barra">
        <span className="termos-barra-info">{TIPOS_TERMO[tipo].descricao}{alterado && <strong> · Alterações não salvas</strong>}</span>
        <div className="termos-barra-botoes">
          <button className="btn btn-secondary btn-sm" onClick={baixarExemplo}><FaDownload /> Baixar exemplo</button>
          {podeEditar && (
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => setRestaurando(true)}><FaUndo /> Restaurar padrão</button>
              <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving || loading}>
                <FaSave /> {saving ? 'Salvando...' : 'Salvar'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="termos-layout">
        <div className="termos-form">
          <div className="card termos-secao">
            <h3>Geração</h3>
            <div className="form-grid">
              <label className="field full field-checkbox">
                <input type="checkbox" disabled={desabilitado} checked={!!cfg.auto_gerar} onChange={(e) => set('auto_gerar', e.target.checked)} />
                Gerar e baixar o termo automaticamente ao salvar o registro
              </label>
              <div className="field">
                <label>Vias</label>
                <select disabled={desabilitado} value={cfg.vias} onChange={(e) => set('vias', Number(e.target.value))}>
                  <option value={1}>1 via</option>
                  <option value={2}>2 vias (Escola e Responsável)</option>
                </select>
              </div>
              <div className="field">
                <label>Tamanho do texto</label>
                <select disabled={desabilitado} value={cfg.fonte_tamanho} onChange={(e) => set('fonte_tamanho', Number(e.target.value))}>
                  {[9, 9.5, 10, 10.5, 11, 11.5, 12, 13].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
          </div>

          <div className="card termos-secao">
            <h3>Cabeçalho</h3>
            <div className="form-grid">
              <div className="field">
                <label>Estilo</label>
                <select disabled={desabilitado} value={cfg.estilo_cabecalho} onChange={(e) => set('estilo_cabecalho', e.target.value)}>
                  <option value="faixa">Faixa colorida</option>
                  <option value="claro">Fundo branco</option>
                </select>
              </div>
              <div className="field">
                <label>Logo</label>
                <select disabled={desabilitado} value={cfg.logo} onChange={(e) => set('logo', e.target.value)}>
                  <option value="padrao">Logo do sistema</option>
                  <option value="personalizado">Imagem própria</option>
                  <option value="nenhum">Sem logo</option>
                </select>
              </div>
              {cfg.logo === 'personalizado' && (
                <div className="field full">
                  <label>Imagem da logo</label>
                  <div className="termos-logo">
                    {cfg.logo_personalizado
                      ? <img src={cfg.logo_personalizado} alt="Logo" style={{ background: cfg.estilo_cabecalho === 'faixa' ? cfg.cor_principal : '#fff' }} />
                      : <span className="field-hint">Nenhuma imagem enviada.</span>}
                    {podeEditar && (
                      <label className="btn btn-secondary btn-sm">
                        Escolher imagem
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={handleLogo} />
                      </label>
                    )}
                  </div>
                  <div className="field-hint">PNG com fundo transparente fica melhor. Na faixa colorida, use uma logo clara.</div>
                </div>
              )}
              <CampoTexto {...campoProps('instituicao')} label="Nome da instituição" />
              <CampoTexto {...campoProps('instituicao_info')} label="Informações abaixo do nome" placeholder="Endereço · CNPJ · Telefone" />
              <div className="field">
                <label>Cor principal</label>
                <input type="color" disabled={desabilitado} value={cfg.cor_principal} onChange={(e) => set('cor_principal', e.target.value)} />
              </div>
              <div className="field">
                <label>Cor de destaque</label>
                <input type="color" disabled={desabilitado} value={cfg.cor_destaque} onChange={(e) => set('cor_destaque', e.target.value)} />
              </div>
            </div>
          </div>

          <div className="card termos-secao">
            <h3>Conteúdo</h3>
            <div className="form-grid">
              <CampoTexto {...campoProps('titulo')} label="Título do termo" />
              <CampoTexto {...campoProps('subtitulo')} label="Subtítulo (opcional)" />
              <CampoTexto {...campoProps('introducao')}
                label="Texto de abertura"
                multiline
                rows={5}
                hint='Cada linha vira um parágrafo. Comece a linha com "# " para criar um título de seção.'
              />
              <label className="field full field-checkbox">
                <input type="checkbox" disabled={desabilitado} checked={!!cfg.mostrar_dados} onChange={(e) => set('mostrar_dados', e.target.checked)} />
                Mostrar o quadro com os dados do registro
              </label>
              {cfg.mostrar_dados && <CampoTexto {...campoProps('titulo_dados')} label="Título do quadro de dados" />}
              <CampoTexto {...campoProps('clausulas_titulo')} label="Título das cláusulas" />
              <CampoTexto {...campoProps('clausulas')} label="Cláusulas" multiline rows={8} hint="Uma cláusula por linha. A numeração é automática. Deixe vazio para não mostrar." />
              <CampoTexto {...campoProps('texto_final')} label="Texto de encerramento" multiline rows={3} />
              <label className="field full field-checkbox">
                <input type="checkbox" disabled={desabilitado} checked={!!cfg.justificar} onChange={(e) => set('justificar', e.target.checked)} />
                Texto justificado
              </label>
            </div>
          </div>

          <div className="card termos-secao">
            <h3>Local, data e assinaturas</h3>
            <div className="form-grid">
              <label className="field full field-checkbox">
                <input type="checkbox" disabled={desabilitado} checked={!!cfg.mostrar_local_data} onChange={(e) => set('mostrar_local_data', e.target.checked)} />
                Mostrar local e data (ex.: "Macau, 30 de novembro de 2026.")
              </label>
              {cfg.mostrar_local_data && <CampoTexto {...campoProps('cidade')} label="Cidade" />}
            </div>
            <div className="termos-assinaturas">
              {cfg.assinaturas.map((a) => (
                <div key={a.chave} className={`termos-assinatura ${a.mostrar ? '' : 'oculta'}`}>
                  <label className="field-checkbox">
                    <input type="checkbox" disabled={desabilitado} checked={!!a.mostrar} onChange={(e) => setAssinatura(a.chave, 'mostrar', e.target.checked)} />
                    <strong>{{ ti: 'TI da escola', diretor: 'Diretor(a)', responsavel: 'Responsável do aluno', aluno: 'Aluno(a)' }[a.chave]}</strong>
                  </label>
                  {a.mostrar && (
                    <div className="form-grid">
                      <div className="field">
                        <label>Texto abaixo da linha</label>
                        <input
                          disabled={desabilitado}
                          value={a.rotulo}
                          onChange={(e) => setAssinatura(a.chave, 'rotulo', e.target.value)}
                          onFocus={(e) => registrarCampo(e, (v) => setAssinatura(a.chave, 'rotulo', v))}
                        />
                      </div>
                      <div className="field">
                        <label>Nome</label>
                        <input
                          disabled={desabilitado}
                          value={a.nome}
                          placeholder='Vazio = "Nome: ____" para preencher à mão'
                          onChange={(e) => setAssinatura(a.chave, 'nome', e.target.value)}
                          onFocus={(e) => registrarCampo(e, (v) => setAssinatura(a.chave, 'nome', v))}
                        />
                      </div>
                      <label className="field full field-checkbox">
                        <input type="checkbox" disabled={desabilitado} checked={!!a.cpf} onChange={(e) => setAssinatura(a.chave, 'cpf', e.target.checked)} />
                        Linha para CPF
                      </label>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="card termos-secao">
            <h3>Rodapé</h3>
            <div className="form-grid">
              <CampoTexto {...campoProps('rodape')} label="Texto do rodapé" />
            </div>
            {podeEditar && (
              <button className="btn btn-ghost btn-sm" onClick={copiarVisualParaTodos}>
                Usar este cabeçalho, cores, assinaturas e rodapé nos outros termos
              </button>
            )}
          </div>
        </div>

        <div className="termos-lateral">
          <div className="card termos-secao">
            <h3>Variáveis</h3>
            <p className="field-hint">
              Clique para inserir no campo de texto em que você está. Na hora de gerar, são trocadas pelos dados do registro.
            </p>
            <div className="termos-variaveis">
              {VARIAVEIS[tipo].map(([chave, desc]) => (
                <button key={chave} type="button" className="termos-variavel" title={desc} onMouseDown={(e) => e.preventDefault()} onClick={() => inserirVariavel(chave)}>
                  {copiado === chave ? 'Copiado!' : `{${chave}}`}
                </button>
              ))}
            </div>
          </div>
          <div className="card termos-preview">
            <div className="termos-preview-titulo">Pré-visualização (dados de exemplo)</div>
            {previewUrl
              ? <iframe title="Pré-visualização do termo" src={`${previewUrl}#toolbar=0&navpanes=0`} />
              : <div className="loading-state">Gerando...</div>}
          </div>
        </div>
      </div>

      {restaurando && (
        <ConfirmDialog
          title="Restaurar modelo padrão"
          message={`Voltar o ${TIPOS_TERMO[tipo].label} para o modelo padrão? As alterações só são gravadas quando você clicar em Salvar.`}
          onCancel={() => setRestaurando(false)}
          onConfirm={() => { setConfigs((atual) => ({ ...atual, [tipo]: configPadrao(tipo) })); setRestaurando(false); setOk('') }}
        />
      )}
    </div>
  )
}
