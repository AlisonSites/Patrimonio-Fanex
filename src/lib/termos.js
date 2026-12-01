import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { supabase } from './supabaseClient.js'
import { carregarLogo } from './exportPdf.js'
import { getUsuarioLogado } from './auth.js'
import { formatCurrency, formatDate, formatarCpf, todayISO } from './utils.js'
import {
  RESPONSAVEL_CUSTO, STATUS_MANUTENCAO, chromebookCodigo, emprestimoCodigo, manutencaoCodigo,
  tiposQuebraLabel, turmaLabel,
} from './chromebook.js'

/**
 * Termos em PDF do módulo Chromebook (entrega, manutenção e empréstimo).
 * O modelo de cada termo é personalizado na tela "Configuração de Termos"
 * e guardado na tabela termos_config; sem configuração salva, vale o padrão.
 * Os textos aceitam variáveis entre chaves, ex.: {aluno}, {numero_serie}.
 */

export const TIPOS_TERMO = {
  entrega: { label: 'Termo de Entrega', descricao: 'Gerado quando um aluno é vinculado a um Chromebook.' },
  manutencao: { label: 'Termo de Manutenção', descricao: 'Gerado quando um Chromebook é registrado para manutenção.' },
  emprestimo: { label: 'Termo de Empréstimo', descricao: 'Gerado quando um Chromebook da escola é emprestado.' },
}

const VARIAVEIS_COMUNS = [
  ['escola', 'Nome da instituição (cabeçalho)'],
  ['aluno', 'Nome do aluno'],
  ['aluno_cpf', 'CPF do aluno'],
  ['matricula', 'Matrícula do aluno'],
  ['turma', 'Turma do aluno'],
  ['unidade', 'Unidade da turma'],
  ['numero_serie', 'Nº de série do Chromebook'],
  ['marca', 'Marca do Chromebook'],
  ['codigo_chromebook', 'Código do Chromebook (CB-0001)'],
  ['data_hoje', 'Data de hoje (30/11/2026)'],
  ['data_extenso', 'Data de hoje por extenso'],
  ['cidade', 'Cidade configurada'],
  ['usuario', 'Usuário que gerou o termo'],
]

export const VARIAVEIS = {
  entrega: VARIAVEIS_COMUNS,
  manutencao: [
    ...VARIAVEIS_COMUNS,
    ['codigo', 'Código da manutenção (MAN-0001)'],
    ['data_ida', 'Data de ida para manutenção'],
    ['ticket', 'Ticket da Geekie'],
    ['assistencia', 'Assistência técnica'],
    ['tipos_quebra', 'Tipos de quebra'],
    ['descricao', 'Descrição do problema'],
    ['custo', 'Custo do conserto'],
    ['quem_paga', 'Quem paga o conserto'],
    ['status', 'Status da manutenção'],
  ],
  emprestimo: [
    ...VARIAVEIS_COMUNS,
    ['codigo', 'Código do empréstimo (EMP-0001)'],
    ['data_retirada', 'Data de retirada'],
    ['devolucao_prevista', 'Devolução prevista'],
    ['motivo', 'Motivo do empréstimo'],
    ['observacao', 'Observação do empréstimo'],
  ],
}

// ---------------------------------------------------------------------
// Modelo padrão
// ---------------------------------------------------------------------

export const ASSINATURAS_PADRAO = [
  { chave: 'ti', mostrar: true, rotulo: 'TI da Escola', nome: '', cpf: false },
  { chave: 'diretor', mostrar: true, rotulo: 'Diretor(a)', nome: '', cpf: false },
  { chave: 'responsavel', mostrar: true, rotulo: 'Responsável pelo(a) aluno(a)', nome: '', cpf: true },
  { chave: 'aluno', mostrar: false, rotulo: 'Aluno(a)', nome: '{aluno}', cpf: false },
]

const BASE = {
  auto_gerar: true,
  vias: 1,
  estilo_cabecalho: 'faixa',
  instituicao: 'Nome da Escola',
  instituicao_info: '',
  logo: 'padrao',
  logo_personalizado: null,
  cor_principal: '#000045',
  cor_destaque: '#FF5400',
  fonte_tamanho: 10.5,
  justificar: true,
  subtitulo: '',
  mostrar_dados: true,
  clausulas_titulo: 'Condições',
  cidade: '',
  mostrar_local_data: true,
  rodape: 'Documento gerado pelo Sistema de Gestão — Patrimônio e Chromebooks.',
}

const MODELOS = {
  entrega: {
    titulo: 'TERMO DE ENTREGA E RESPONSABILIDADE DE CHROMEBOOK',
    titulo_dados: 'Dados do aluno e do equipamento',
    introducao:
      'Pelo presente termo, a {escola} entrega ao(à) aluno(a) {aluno}, da turma {turma}, o Chromebook de número de série {numero_serie}, da marca {marca}, em perfeito estado de funcionamento, para uso nas atividades escolares.',
    clausulas: [
      'O equipamento destina-se a atividades pedagógicas, e seu uso deve seguir as orientações da escola.',
      'O(a) aluno(a) e seu responsável comprometem-se a zelar pela conservação do equipamento, do carregador e dos demais acessórios.',
      'Em caso de defeito, dano, perda, furto ou roubo, a escola deve ser comunicada imediatamente. Nos casos de furto ou roubo, deve ser apresentado o boletim de ocorrência.',
      'Danos causados por mau uso, quedas, líquidos ou negligência poderão ter o conserto cobrado do responsável.',
      'É proibido desmontar o equipamento, remover etiquetas de identificação ou instalar programas não autorizados.',
      'O equipamento poderá ser recolhido pela escola para manutenção, atualização ou verificação a qualquer momento.',
    ].join('\n'),
    texto_final: 'Declaro ter recebido o equipamento descrito acima em perfeitas condições e estar de acordo com as condições deste termo.',
  },
  manutencao: {
    titulo: 'TERMO DE ENVIO PARA MANUTENÇÃO DE CHROMEBOOK',
    titulo_dados: 'Dados da manutenção',
    introducao:
      'Pelo presente termo, registra-se que o Chromebook de número de série {numero_serie}, da marca {marca}, utilizado pelo(a) aluno(a) {aluno}, da turma {turma}, foi recolhido em {data_ida} para manutenção, com o seguinte problema relatado: {tipos_quebra}.',
    clausulas: [
      'O equipamento será encaminhado à assistência técnica {assistencia}, sob o chamado {ticket}.',
      'O prazo de conserto depende da avaliação da assistência técnica. A escola avisará o responsável quando o equipamento retornar.',
      'Se o dano tiver sido causado por mau uso, o custo do conserto poderá ser cobrado do responsável, conforme o termo de entrega.',
      'Durante a manutenção, a escola poderá emprestar um Chromebook ao(à) aluno(a), mediante termo de empréstimo próprio.',
    ].join('\n'),
    texto_final: 'As partes declaram estar cientes do envio do equipamento para manutenção nas condições acima.',
  },
  emprestimo: {
    titulo: 'TERMO DE EMPRÉSTIMO DE CHROMEBOOK',
    titulo_dados: 'Dados do empréstimo',
    introducao:
      'Pelo presente termo, a {escola} empresta ao(à) aluno(a) {aluno}, da turma {turma}, o Chromebook de número de série {numero_serie}, da marca {marca}, retirado em {data_retirada}, com devolução prevista para {devolucao_prevista}.',
    clausulas: [
      'O equipamento é de propriedade da escola e deve ser usado apenas em atividades pedagógicas.',
      'O(a) aluno(a) deve devolver o equipamento até a data prevista, ou antes, se a escola solicitar, nas mesmas condições em que o recebeu.',
      'O(a) aluno(a) e seu responsável comprometem-se a zelar pelo equipamento, pelo carregador e pelos acessórios.',
      'Em caso de dano, perda, furto ou roubo, a escola deve ser comunicada imediatamente. Danos causados por mau uso poderão ser cobrados do responsável.',
    ].join('\n'),
    texto_final: 'Declaro ter recebido o equipamento descrito acima em perfeitas condições e me comprometo a devolvê-lo conforme este termo.',
  },
}

export function configPadrao(tipo) {
  return { ...BASE, ...MODELOS[tipo], assinaturas: ASSINATURAS_PADRAO.map((a) => ({ ...a })) }
}

// Junta a configuração salva com o padrão (campos novos ganham o valor padrão)
export function mesclarConfig(tipo, salva) {
  const padrao = configPadrao(tipo)
  if (!salva) return padrao
  const assinaturasSalvas = Array.isArray(salva.assinaturas) ? salva.assinaturas : []
  return {
    ...padrao,
    ...salva,
    assinaturas: padrao.assinaturas.map((a) => ({ ...a, ...(assinaturasSalvas.find((s) => s.chave === a.chave) || {}) })),
  }
}

export async function carregarConfigTermo(tipo) {
  const { data, error } = await supabase.from('termos_config').select('config').eq('tipo', tipo).maybeSingle()
  // Sem a tabela (script ainda não executado) ou sem linha salva: usa o padrão
  if (error || !data) return configPadrao(tipo)
  return mesclarConfig(tipo, data.config)
}

// ---------------------------------------------------------------------
// Dados de cada termo
// ---------------------------------------------------------------------

const NAO_INFORMADO = 'não informado'
const SELECT_ALUNO = 'alunos(id,nome,cpf,matricula,turmas(nome,ano_letivo,unidades(nome)))'

function varsAluno(aluno) {
  return {
    aluno: aluno?.nome || NAO_INFORMADO,
    aluno_cpf: aluno?.cpf ? formatarCpf(aluno.cpf) : NAO_INFORMADO,
    matricula: aluno?.matricula || NAO_INFORMADO,
    turma: aluno?.turmas ? turmaLabel(aluno.turmas) : NAO_INFORMADO,
    unidade: aluno?.turmas?.unidades?.nome || NAO_INFORMADO,
  }
}

function varsChromebook(cb) {
  return {
    numero_serie: cb?.numero_serie || NAO_INFORMADO,
    marca: cb?.marca || NAO_INFORMADO,
    codigo_chromebook: cb?.id ? chromebookCodigo(cb.id) : NAO_INFORMADO,
  }
}

// campos: quadro de dados do PDF ({ rotulo, valor, largo })
function montarEntrega(cb) {
  const v = { ...varsAluno(cb.alunos), ...varsChromebook(cb), data_entrega: formatDate(todayISO()) }
  return {
    vars: v,
    campos: [
      { rotulo: 'Aluno(a)', valor: v.aluno, largo: true },
      { rotulo: 'CPF do aluno', valor: v.aluno_cpf },
      { rotulo: 'Matrícula', valor: v.matricula },
      { rotulo: 'Turma', valor: v.turma },
      { rotulo: 'Unidade', valor: v.unidade },
      { rotulo: 'Nº de série', valor: v.numero_serie },
      { rotulo: 'Marca', valor: v.marca },
      { rotulo: 'Código', valor: v.codigo_chromebook },
      { rotulo: 'Data da entrega', valor: v.data_entrega },
    ],
    arquivo: `termo-entrega-${v.numero_serie}`,
  }
}

function montarManutencao(m) {
  const v = {
    ...varsAluno(m.alunos),
    ...varsChromebook(m.chromebooks),
    codigo: manutencaoCodigo(m.id),
    data_ida: formatDate(m.data_ida),
    ticket: m.ticket_geekie || NAO_INFORMADO,
    assistencia: m.assistencias_tecnicas?.nome || NAO_INFORMADO,
    tipos_quebra: tiposQuebraLabel(m.tipos_quebra),
    descricao: m.descricao || NAO_INFORMADO,
    custo: m.custo != null ? formatCurrency(m.custo) : NAO_INFORMADO,
    quem_paga: RESPONSAVEL_CUSTO[m.responsavel_custo] || NAO_INFORMADO,
    status: STATUS_MANUTENCAO[m.status]?.label || m.status || NAO_INFORMADO,
  }
  return {
    vars: v,
    campos: [
      { rotulo: 'Código', valor: v.codigo },
      { rotulo: 'Data de ida', valor: v.data_ida },
      { rotulo: 'Nº de série', valor: v.numero_serie },
      { rotulo: 'Marca', valor: v.marca },
      { rotulo: 'Propriedade', valor: m.chromebooks?.propriedade === 'escola' ? 'Escola' : 'Aluno' },
      { rotulo: 'Status', valor: v.status },
      { rotulo: 'Aluno(a)', valor: v.aluno, largo: true },
      { rotulo: 'Turma', valor: v.turma },
      { rotulo: 'Matrícula', valor: v.matricula },
      { rotulo: 'Ticket Geekie', valor: v.ticket },
      { rotulo: 'Assistência técnica', valor: v.assistencia },
      { rotulo: 'Tipo de quebra', valor: v.tipos_quebra, largo: true },
      { rotulo: 'Descrição do problema', valor: v.descricao, largo: true },
      { rotulo: 'Custo', valor: v.custo },
      { rotulo: 'Quem paga', valor: v.quem_paga },
    ],
    arquivo: `termo-manutencao-${v.codigo}-${v.numero_serie}`,
  }
}

function montarEmprestimo(e) {
  const motivo = e.manutencoes
    ? `Chromebook próprio (${e.manutencoes.chromebooks?.numero_serie || '-'}) em manutenção — ticket ${e.manutencoes.ticket_geekie}`
    : NAO_INFORMADO
  const v = {
    ...varsAluno(e.alunos),
    ...varsChromebook(e.chromebooks),
    codigo: emprestimoCodigo(e.id),
    data_retirada: formatDate(e.data_retirada),
    devolucao_prevista: e.devolucao_prevista ? formatDate(e.devolucao_prevista) : 'a definir',
    motivo,
    observacao: e.observacao || NAO_INFORMADO,
  }
  const campos = [
    { rotulo: 'Código', valor: v.codigo },
    { rotulo: 'Data de retirada', valor: v.data_retirada },
    { rotulo: 'Aluno(a)', valor: v.aluno, largo: true },
    { rotulo: 'CPF do aluno', valor: v.aluno_cpf },
    { rotulo: 'Matrícula', valor: v.matricula },
    { rotulo: 'Turma', valor: v.turma },
    { rotulo: 'Devolução prevista', valor: v.devolucao_prevista },
    { rotulo: 'Nº de série', valor: v.numero_serie },
    { rotulo: 'Marca', valor: v.marca },
    { rotulo: 'Motivo', valor: v.motivo, largo: true },
  ]
  if (e.observacao) campos.push({ rotulo: 'Observação', valor: e.observacao, largo: true })
  return { vars: v, campos, arquivo: `termo-emprestimo-${v.codigo}-${v.numero_serie}` }
}

export async function buscarDadosTermo(tipo, id) {
  if (tipo === 'entrega') {
    const { data, error } = await supabase
      .from('chromebooks')
      .select(`id,numero_serie,marca,${SELECT_ALUNO}`)
      .eq('id', id)
      .single()
    if (error) throw error
    return montarEntrega(data)
  }
  if (tipo === 'manutencao') {
    const base = `*, chromebooks(id,numero_serie,marca,propriedade), ${SELECT_ALUNO}`
    let res = await supabase.from('manutencoes').select(`${base}, assistencias_tecnicas(nome)`).eq('id', id).single()
    // Assistências técnicas ainda não criadas no banco: busca sem elas
    if (res.error?.message?.includes('assistencia')) res = await supabase.from('manutencoes').select(base).eq('id', id).single()
    if (res.error) throw res.error
    return montarManutencao(res.data)
  }
  const { data, error } = await supabase
    .from('emprestimos')
    .select(`*, chromebooks(id,numero_serie,marca), ${SELECT_ALUNO}, manutencoes(ticket_geekie,chromebooks(numero_serie))`)
    .eq('id', id)
    .single()
  if (error) throw error
  return montarEmprestimo(data)
}

// Dados fictícios para a pré-visualização na tela de configuração
export function dadosExemplo(tipo) {
  const aluno = {
    nome: 'Maria Eduarda da Silva',
    cpf: '12345678909',
    matricula: '2026001',
    turmas: { nome: '9° ANO A', ano_letivo: 2026, unidades: { nome: 'Unidade Centro' } },
  }
  const cb = { id: 12, numero_serie: '09X09QAT802858A', marca: 'Samsung', propriedade: 'aluno' }
  if (tipo === 'entrega') return montarEntrega({ ...cb, alunos: aluno })
  if (tipo === 'manutencao') {
    return montarManutencao({
      id: 7, data_ida: todayISO(), ticket_geekie: '458921', tipos_quebra: ['tela', 'teclado'],
      descricao: 'Tela trincada no canto inferior e teclas sem resposta.', status: 'pendente',
      custo: null, responsavel_custo: 'familia', chromebooks: cb, alunos: aluno,
      assistencias_tecnicas: { nome: 'TecInfo Assistência' },
    })
  }
  return montarEmprestimo({
    id: 3, data_retirada: todayISO(), devolucao_prevista: null, observacao: null,
    chromebooks: { ...cb, id: 40, numero_serie: '09WZ9QCTC02256R', propriedade: 'escola' },
    alunos: aluno, manutencoes: { ticket_geekie: '458921', chromebooks: { numero_serie: '09X09QAT802858A' } },
  })
}

// ---------------------------------------------------------------------
// Geração do PDF
// ---------------------------------------------------------------------

function hexParaRgb(hex, padrao = [0, 0, 69]) {
  const h = String(hex || '').replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return padrao
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
}

export function aplicarVariaveis(texto, vars) {
  return String(texto || '').replace(/\{(\w+)\}/g, (original, chave) => (chave in vars ? String(vars[chave]) : original))
}

function carregarImagem(src) {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

// Logo branca padrão pintada com a cor principal (para cabeçalho claro)
async function pintarLogo(dataUrl, cor) {
  const img = await carregarImagem(dataUrl)
  if (!img) return dataUrl
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = `rgb(${cor.join(',')})`
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

// A logo aparece pequena no cabeçalho: reduz a imagem para o PDF não ficar pesado
async function reduzirImagem(dataUrl, maxLado = 420) {
  const img = await carregarImagem(dataUrl)
  if (!img) return null
  const escala = Math.min(1, maxLado / Math.max(img.naturalWidth, img.naturalHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * escala))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * escala))
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
  return { dataUrl: canvas.toDataURL('image/png'), proporcao: img.naturalWidth / img.naturalHeight }
}

const cacheLogos = new Map()

async function obterLogo(cfg) {
  if (cfg.logo === 'nenhum') return null
  const chave = cfg.logo === 'personalizado' && cfg.logo_personalizado
    ? cfg.logo_personalizado
    : `padrao|${cfg.estilo_cabecalho === 'claro' ? cfg.cor_principal : 'branca'}`
  if (cacheLogos.has(chave)) return cacheLogos.get(chave)

  let logo = null
  if (cfg.logo === 'personalizado' && cfg.logo_personalizado) {
    logo = await reduzirImagem(cfg.logo_personalizado)
  } else {
    const padrao = await carregarLogo()
    if (padrao) {
      const origem = cfg.estilo_cabecalho === 'claro' ? await pintarLogo(padrao.dataUrl, hexParaRgb(cfg.cor_principal)) : padrao.dataUrl
      logo = await reduzirImagem(origem)
    }
  }
  if (cacheLogos.size > 20) cacheLogos.clear()
  cacheLogos.set(chave, logo)
  return logo
}

const MARGEM = 50
const ALTURA_CABECALHO = 84
const TEXTO = [33, 34, 59]
const CINZA = [90, 93, 114]
const BORDA = [227, 229, 238]

function desenharTermo(doc, cfg, dados, logo) {
  const L = doc.internal.pageSize.getWidth()
  const A = doc.internal.pageSize.getHeight()
  const largura = L - MARGEM * 2
  const principal = hexParaRgb(cfg.cor_principal)
  const destaque = hexParaRgb(cfg.cor_destaque, [255, 84, 0])
  const tam = Math.min(14, Math.max(8, Number(cfg.fonte_tamanho) || 10.5))
  const v = dados.vars
  const t = (texto) => aplicarVariaveis(texto, v)
  let y

  function garantirEspaco(altura) {
    if (y + altura > A - 56) {
      doc.addPage()
      y = MARGEM
    }
  }

  // ----- Cabeçalho -----
  const faixa = cfg.estilo_cabecalho !== 'claro'
  if (faixa) {
    doc.setFillColor(...principal)
    doc.rect(0, 0, L, ALTURA_CABECALHO, 'F')
    doc.setFillColor(...destaque)
    doc.rect(0, ALTURA_CABECALHO, L, 3, 'F')
  } else {
    doc.setFillColor(...destaque)
    doc.rect(MARGEM, ALTURA_CABECALHO, largura, 2, 'F')
  }
  let xTexto = MARGEM
  if (logo) {
    const alturaMax = 48
    let larguraLogo = Math.min(alturaMax * logo.proporcao, 140)
    const alturaLogo = larguraLogo / logo.proporcao
    doc.addImage(logo.dataUrl, 'PNG', MARGEM, (ALTURA_CABECALHO - alturaLogo) / 2, larguraLogo, alturaLogo)
    xTexto = MARGEM + larguraLogo + 18
  }
  const larguraCabecalho = L - MARGEM - xTexto
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  doc.setTextColor(...(faixa ? [255, 255, 255] : principal))
  const nomeLinhas = doc.splitTextToSize(t(cfg.instituicao), larguraCabecalho).slice(0, 2)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const infoLinhas = cfg.instituicao_info ? doc.splitTextToSize(t(cfg.instituicao_info), larguraCabecalho).slice(0, 3) : []
  const alturaBloco = nomeLinhas.length * 18 + infoLinhas.length * 12
  let yCab = (ALTURA_CABECALHO - alturaBloco) / 2 + 13
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(15)
  nomeLinhas.forEach((linha) => { doc.text(linha, xTexto, yCab); yCab += 18 })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...(faixa ? [215, 222, 245] : CINZA))
  infoLinhas.forEach((linha) => { doc.text(linha, xTexto, yCab - 4); yCab += 12 })

  // ----- Título -----
  y = ALTURA_CABECALHO + 40
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.setTextColor(...principal)
  doc.splitTextToSize(t(cfg.titulo), largura).forEach((linha) => {
    doc.text(linha, L / 2, y, { align: 'center' })
    y += 18
  })
  if (cfg.subtitulo) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9.5)
    doc.setTextColor(...CINZA)
    doc.splitTextToSize(t(cfg.subtitulo), largura).forEach((linha) => {
      doc.text(linha, L / 2, y, { align: 'center' })
      y += 13
    })
  }
  doc.setFillColor(...destaque)
  doc.rect(L / 2 - 30, y - 6, 60, 2, 'F')
  y += 18

  // ----- Blocos de texto -----
  const alturaLinha = tam * 1.5

  function escreverLinha(linha, x, larguraLinha, justificar) {
    const palavras = linha.trim().split(/\s+/)
    if (!justificar || palavras.length < 2) {
      doc.text(linha.trim(), x, y)
      return
    }
    const somaPalavras = palavras.reduce((s, p) => s + doc.getTextWidth(p), 0)
    const espaco = (larguraLinha - somaPalavras) / (palavras.length - 1)
    let xp = x
    palavras.forEach((p) => {
      doc.text(p, xp, y)
      xp += doc.getTextWidth(p) + espaco
    })
  }

  function paragrafo(texto, x = MARGEM, larguraTexto = largura) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(tam)
    doc.setTextColor(...TEXTO)
    const linhas = doc.splitTextToSize(texto, larguraTexto)
    linhas.forEach((linha, i) => {
      garantirEspaco(alturaLinha)
      escreverLinha(linha, x, larguraTexto, cfg.justificar && i < linhas.length - 1)
      y += alturaLinha
    })
  }

  function tituloSecao(texto) {
    garantirEspaco(alturaLinha * 3)
    y += 4
    doc.setFillColor(...destaque)
    doc.rect(MARGEM, y - tam + 1, 3, tam + 1, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(tam + 1)
    doc.setTextColor(...principal)
    doc.text(texto, MARGEM + 10, y)
    y += alturaLinha + 2
  }

  // Texto livre: cada linha é um parágrafo; linha começando com "# " vira título
  function blocoTexto(texto) {
    const linhas = t(texto).split('\n').map((l) => l.trim()).filter(Boolean)
    linhas.forEach((linha) => {
      if (linha.startsWith('# ')) tituloSecao(linha.slice(2))
      else {
        paragrafo(linha)
        y += tam * 0.5
      }
    })
  }

  if (cfg.introducao) {
    blocoTexto(cfg.introducao)
    y += 4
  }

  // ----- Quadro de dados -----
  if (cfg.mostrar_dados && dados.campos?.length) {
    if (cfg.titulo_dados) tituloSecao(t(cfg.titulo_dados))
    const rotuloStyle = { fontStyle: 'bold', textColor: principal, fillColor: [244, 245, 249] }
    const corpo = []
    let pendente = null
    dados.campos.forEach((c) => {
      if (c.largo) {
        if (pendente) { corpo.push([...pendente, '', '']); pendente = null }
        corpo.push([{ content: c.rotulo, styles: rotuloStyle }, { content: c.valor, colSpan: 3 }])
      } else if (pendente) {
        corpo.push([...pendente, { content: c.rotulo, styles: rotuloStyle }, c.valor])
        pendente = null
      } else {
        pendente = [{ content: c.rotulo, styles: rotuloStyle }, c.valor]
      }
    })
    if (pendente) corpo.push([...pendente, '', ''])
    autoTable(doc, {
      startY: y - 4,
      body: corpo,
      theme: 'grid',
      margin: { left: MARGEM, right: MARGEM, top: MARGEM, bottom: 56 },
      styles: { fontSize: tam - 1.5, cellPadding: 5, textColor: TEXTO, lineColor: BORDA, lineWidth: 0.5, valign: 'middle' },
      columnStyles: { 0: { cellWidth: 100 }, 2: { cellWidth: 100 } },
    })
    y = doc.lastAutoTable.finalY + 22
  }

  // ----- Cláusulas numeradas -----
  const clausulas = t(cfg.clausulas).split('\n').map((l) => l.trim()).filter(Boolean)
  if (clausulas.length) {
    if (cfg.clausulas_titulo) tituloSecao(t(cfg.clausulas_titulo))
    clausulas.forEach((c, i) => {
      garantirEspaco(alturaLinha)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(tam)
      doc.setTextColor(...principal)
      doc.text(`${i + 1}.`, MARGEM, y)
      paragrafo(c, MARGEM + 18, largura - 18)
      y += tam * 0.4
    })
    y += 6
  }

  if (cfg.texto_final) blocoTexto(cfg.texto_final)

  // ----- Local e data -----
  if (cfg.mostrar_local_data) {
    y += 6
    garantirEspaco(alturaLinha * 2)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(tam)
    doc.setTextColor(...TEXTO)
    const cidade = t(cfg.cidade).trim()
    doc.text(`${cidade ? `${cidade}, ` : ''}${v.data_extenso}.`, L - MARGEM, y, { align: 'right' })
    y += alturaLinha
  }

  // ----- Assinaturas (duas por linha; a última sozinha fica centralizada) -----
  const assinaturas = (cfg.assinaturas || []).filter((a) => a.mostrar)
  if (assinaturas.length) {
    y += 20
    // Até 3 assinaturas ficam lado a lado na mesma linha; com 4, duas por linha
    const porLinha = assinaturas.length === 3 ? 3 : Math.min(assinaturas.length, 2)
    const vao = porLinha === 3 ? 18 : 40
    const larguraColuna = (largura - vao * (porLinha - 1)) / porLinha
    const tamRotulo = porLinha === 3 ? tam - 1 : tam - 0.5
    const tamNome = tam - 1.5

    // "Nome: ____" com o traço do tamanho da coluna (o de CPF fica igual, alinhado)
    function campoEmBranco(prefixo, larguraAlvo = larguraColuna - 16) {
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(tamNome)
      let texto = `${prefixo}: `
      while (doc.getTextWidth(`${texto}_`) <= larguraAlvo) texto += '_'
      return texto
    }

    for (let i = 0; i < assinaturas.length; i += porLinha) {
      const grupo = assinaturas.slice(i, i + porLinha)
      // Altura: espaço para assinar + rótulo (até 2 linhas) + nome + CPF
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(tamRotulo)
      const rotulos = grupo.map((a) => doc.splitTextToSize(t(a.rotulo), larguraColuna - 8))
      const linhasRotulo = Math.max(...rotulos.map((r) => r.length))
      const alturaBloco = 30 + (linhasRotulo + 1 + (grupo.some((a) => a.cpf) ? 1 : 0)) * 13 + 22
      garantirEspaco(alturaBloco)
      const larguraGrupo = grupo.length * larguraColuna + (grupo.length - 1) * vao
      const xInicial = MARGEM + (largura - larguraGrupo) / 2
      grupo.forEach((a, k) => {
        const x = xInicial + k * (larguraColuna + vao)
        const centro = x + larguraColuna / 2
        let ya = y + 30
        doc.setDrawColor(...TEXTO)
        doc.setLineWidth(0.6)
        doc.line(x + 6, ya, x + larguraColuna - 6, ya)
        ya += 13
        doc.setFont('helvetica', 'bold')
        doc.setFontSize(tamRotulo)
        doc.setTextColor(...principal)
        rotulos[k].forEach((linha) => { doc.text(linha, centro, ya, { align: 'center' }); ya += 13 })
        ya += (linhasRotulo - rotulos[k].length) * 13
        doc.setTextColor(...CINZA)
        const nome = t(a.nome).trim()
        const linhaNome = nome || campoEmBranco('Nome')
        doc.setFont('helvetica', 'normal')
        doc.setFontSize(tamNome)
        doc.text(doc.splitTextToSize(linhaNome, larguraColuna)[0], centro, ya, { align: 'center' })
        if (a.cpf) {
          ya += 13
          const linhaCpf = campoEmBranco('CPF', nome ? larguraColuna - 16 : doc.getTextWidth(linhaNome))
          // alinha o "CPF:" com o "Nome:" quando o nome é para preencher à mão
          doc.text(linhaCpf, nome ? centro : centro - doc.getTextWidth(linhaNome) / 2, ya, { align: nome ? 'center' : 'left' })
        }
      })
      y += alturaBloco
    }
  }
}

function desenharRodapes(doc, cfg, dados, paginasPorVia) {
  const L = doc.internal.pageSize.getWidth()
  const A = doc.internal.pageSize.getHeight()
  const total = doc.internal.getNumberOfPages()
  const rodape = aplicarVariaveis(cfg.rodape, dados.vars)
  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setDrawColor(...BORDA)
    doc.setLineWidth(0.6)
    doc.line(MARGEM, A - 36, L - MARGEM, A - 36)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...CINZA)
    if (rodape) doc.text(doc.splitTextToSize(rodape, L - MARGEM * 2 - 140)[0], MARGEM, A - 22)
    const via = paginasPorVia.find((p) => i >= p.de && i <= p.ate)
    const texto = via?.rotulo ? `${via.rotulo} · Página ${i - via.de + 1} de ${via.ate - via.de + 1}` : `Página ${i} de ${total}`
    doc.text(texto, L - MARGEM, A - 22, { align: 'right' })
  }
}

export async function gerarTermoPDF(tipo, config, dados) {
  const cfg = mesclarConfig(tipo, config)
  const usuario = getUsuarioLogado()
  const hoje = new Date()
  const vars = {
    ...dados.vars,
    escola: cfg.instituicao || '',
    cidade: cfg.cidade || '',
    data_hoje: hoje.toLocaleDateString('pt-BR'),
    data_extenso: hoje.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' }),
    usuario: usuario?.nome || NAO_INFORMADO,
  }
  // Variáveis dentro dos próprios valores da configuração (ex.: {cidade} = "{escola}") não são expandidas de novo
  const completo = { ...dados, vars }

  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  doc.setProperties({ title: aplicarVariaveis(cfg.titulo, vars) })
  const logo = await obterLogo(cfg)
  const rotulos = Number(cfg.vias) === 2 ? ['1ª via — Escola', '2ª via — Responsável'] : [null]
  const paginasPorVia = []
  rotulos.forEach((rotulo, i) => {
    if (i > 0) doc.addPage()
    const de = doc.internal.getNumberOfPages()
    desenharTermo(doc, cfg, completo, logo)
    paginasPorVia.push({ rotulo, de, ate: doc.internal.getNumberOfPages() })
  })
  desenharRodapes(doc, cfg, completo, paginasPorVia)
  return doc
}

function nomeArquivo(base) {
  return `${base}`
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/-+/g, '-')
    .toLowerCase() + '.pdf'
}

/** Gera e baixa o termo de um registro (id do Chromebook, da manutenção ou do empréstimo). */
export async function baixarTermo(tipo, id, configInformada) {
  const config = configInformada || (await carregarConfigTermo(tipo))
  const dados = await buscarDadosTermo(tipo, id)
  const doc = await gerarTermoPDF(tipo, config, dados)
  doc.save(nomeArquivo(dados.arquivo))
}

/**
 * Chamado logo depois de salvar: gera o termo se a geração automática estiver
 * ligada para esse tipo. Devolve true se gerou.
 */
export async function gerarTermoAutomatico(tipo, id) {
  const config = await carregarConfigTermo(tipo)
  if (!config.auto_gerar) return false
  await baixarTermo(tipo, id, config)
  return true
}
