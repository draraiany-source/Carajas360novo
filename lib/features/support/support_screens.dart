import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_theme.dart';
import '../../core/constants/app_constants.dart';
import '../../core/constants/app_assets.dart';
import '../../core/utils/demo_data.dart';
import '../../shared/models/models.dart';
import '../../shared/services/firebase_service.dart';
import '../../shared/widgets/widgets.dart';

class SupportScreen extends StatelessWidget {
  const SupportScreen({super.key});

  static const _faq = [
    {
      'q': 'Como contratar um profissional?',
      'a':
          'Busque a categoria, escolha o profissional, veja avaliações, contrate e pague com segurança.'
    },
    {
      'q': 'O pagamento é seguro?',
      'a':
          'Sim! O valor fica retido até a conclusão do serviço. PIX, cartão e carteira digital.'
    },
    {
      'q': 'Como cancelar um pedido?',
      'a':
          'Acesse o pedido em andamento e toque em "Cancelar". Dependendo do status, pode haver taxa.'
    },
    {
      'q': 'Como avaliar um profissional?',
      'a':
          'Após concluído o serviço, você receberá uma notificação para avaliar com estrelas e comentário.'
    },
    {
      'q': 'Como me tornar prestador?',
      'a':
          'Acesse "Cadastrar como prestador" no menu, envie documentos e aguarde aprovação em até 24h.'
    },
    {
      'q': 'Como usar cupom de desconto?',
      'a': 'Na tela de pagamento, toque em "Adicionar cupom" e insira o código.'
    },
  ];

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Central de Ajuda')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Container(
              decoration: AppDecorations.gradient(AppGradients.primary, r: 20),
              padding: const EdgeInsets.all(20),
              child: Column(children: [
                const Text('❓', style: TextStyle(fontSize: 40)),
                const SizedBox(height: 8),
                const Text('Como podemos ajudar?',
                    style: TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                        fontSize: 18)),
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(
                      child: _contactBtn(
                          '💬', 'Chat', () => _openTicket(context))),
                  const SizedBox(width: 8),
                  Expanded(
                      child: _contactBtn(
                          '📧',
                          'E-mail',
                          () => _launch(
                              'mailto:suporte@grupo360tech.com.br?subject=Ajuda%20Carajas%20360'))),
                  const SizedBox(width: 8),
                  Expanded(
                      child: _contactBtn(
                          '🎟️', 'Chamado', () => _openTicket(context)))
                ]),
              ])),
          const SizedBox(height: 20),
          const SecHeader(title: 'Perguntas frequentes'),
          const SizedBox(height: 12),
          for (final item in _faq) _FaqTile(q: item['q']!, a: item['a']!),
          const SizedBox(height: 20),
          Container(
              decoration: AppDecorations.card(r: 18),
              padding: const EdgeInsets.all(20),
              child: Column(children: [
                const Text('🎟️ Abrir chamado',
                    style:
                        TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                const SizedBox(height: 8),
                const Text('Não encontrou o que procurava?',
                    style: TextStyle(color: AppColors.textLight, fontSize: 13)),
                const SizedBox(height: 14),
                SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                        onPressed: () => _openTicket(context),
                        icon: const Icon(Icons.support_agent_rounded),
                        label: const Text('Falar com suporte',
                            style: TextStyle(fontWeight: FontWeight.w700)))),
              ])),
          const SizedBox(height: 40),
        ]),
      );

  Widget _contactBtn(String icon, String label, VoidCallback onTap) =>
      GestureDetector(
          onTap: onTap,
          child: Container(
              padding: const EdgeInsets.symmetric(vertical: 12),
              decoration: BoxDecoration(
                  color: Colors.white.withOpacity(0.2),
                  borderRadius: BorderRadius.circular(14)),
              child: Column(children: [
                Text(icon, style: const TextStyle(fontSize: 22)),
                const SizedBox(height: 4),
                Text(label,
                    style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w700,
                        fontSize: 11))
              ])));

  Future<void> _launch(String url) async {
    final uri = Uri.parse(url);
    if (await canLaunchUrl(uri))
      await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  void _openTicket(BuildContext ctx) {
    final subj = TextEditingController();
    final msg = TextEditingController();
    showModalBottomSheet(
        context: ctx,
        isScrollControlled: true,
        builder: (_) => Padding(
              padding: EdgeInsets.fromLTRB(
                  20, 0, 20, MediaQuery.of(ctx).viewInsets.bottom + 32),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const SizedBox(height: 8),
                const SheetHandle(),
                const SizedBox(height: 16),
                const Text('Abrir chamado',
                    style:
                        TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                const SizedBox(height: 16),
                TextFormField(
                    controller: subj,
                    decoration: const InputDecoration(hintText: 'Assunto')),
                const SizedBox(height: 10),
                TextFormField(
                    controller: msg,
                    maxLines: 4,
                    decoration: const InputDecoration(
                        hintText: 'Descreva o problema...')),
                const SizedBox(height: 14),
                SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                        onPressed: () async {
                          await FS.createSupportTicket(subj.text, msg.text);
                          if (ctx.mounted) {
                            Navigator.pop(ctx);
                            snack(ctx,
                                '✅ Chamado enviado! Em breve entraremos em contato.',
                                bg: AppColors.secondary);
                          }
                        },
                        child: const Text('Enviar chamado'))),
              ]),
            ));
  }
}

class _FaqTile extends StatelessWidget {
  final String q, a;
  const _FaqTile({required this.q, required this.a});
  @override
  Widget build(BuildContext context) => ExpansionTile(
        title: Text(q,
            style: const TextStyle(
                fontWeight: FontWeight.w700,
                fontSize: 13,
                color: AppColors.textDark)),
        children: [
          Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: Text(a,
                  style: const TextStyle(
                      fontSize: 13, color: AppColors.textMedium, height: 1.5)))
        ],
      );
}

class CouponsScreen extends StatefulWidget {
  const CouponsScreen({super.key});
  @override
  State<CouponsScreen> createState() => _CouponsState();
}

class _CouponsState extends State<CouponsScreen> {
  final _ctrl = TextEditingController();
  bool _checking = false;
  CouponModel? _found;
  String? _err;

  static final _demo = [
    CouponModel(
        id: '1',
        code: 'PROMO30',
        description: '30% OFF em qualquer serviço',
        discount: 30,
        isPercentage: true,
        minValue: 50,
        expiresAt: DateTime.now().add(const Duration(days: 7))),
    CouponModel(
        id: '2',
        code: 'FRETE0',
        description: 'Frete grátis no Mercado',
        discount: 15,
        isPercentage: false,
        minValue: 30,
        expiresAt: DateTime.now().add(const Duration(days: 3))),
    CouponModel(
        id: '3',
        code: 'SAUDE20',
        description: '20% OFF em consultas',
        discount: 20,
        isPercentage: true,
        minValue: 100,
        expiresAt: DateTime.now().add(const Duration(days: 14)),
        category: 'health'),
    CouponModel(
        id: '4',
        code: 'WELCOME50',
        description: 'R\$ 50 no 1º pedido',
        discount: 50,
        isPercentage: false,
        minValue: 80,
        expiresAt: DateTime.now().add(const Duration(days: 30))),
  ];

  Future<void> _check() async {
    final code = _ctrl.text.trim().toUpperCase();
    if (code.isEmpty) return;
    setState(() {
      _checking = true;
      _found = null;
      _err = null;
    });
    final coupon = await FS.validateCoupon(code);
    if (!mounted) return;
    if (coupon != null) {
      setState(() {
        _found = coupon;
        _checking = false;
      });
      snack(context, '🎉 Cupom válido! ${coupon.label}',
          bg: AppColors.secondary);
    } else {
      CouponModel? demo;
      if (DemoData.allow) {
        demo = _demo.firstWhere((c) => c.code == code,
            orElse: () => CouponModel(
                id: '',
                code: '',
                description: '',
                discount: 0,
                expiresAt: DateTime.now().subtract(const Duration(days: 1))));
      }
      if (demo != null && demo.code.isNotEmpty && demo.isValid) {
        setState(() {
          _found = demo;
          _checking = false;
        });
        snack(context, '🎉 Cupom válido! ${demo.label}',
            bg: AppColors.secondary);
      } else {
        setState(() {
          _err = 'Cupom inválido ou expirado';
          _checking = false;
        });
        snack(context, '❌ Cupom inválido', bg: AppColors.error);
      }
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Meus Cupons')),
        body: ListView(padding: const EdgeInsets.all(16), children: [
          Container(
              decoration: AppDecorations.card(r: 18),
              padding: const EdgeInsets.all(18),
              child: Column(children: [
                const Text('🎟️ Adicionar cupom',
                    style:
                        TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                const SizedBox(height: 12),
                Row(children: [
                  Expanded(
                      child: TextFormField(
                          controller: _ctrl,
                          textCapitalization: TextCapitalization.characters,
                          decoration: const InputDecoration(
                              hintText: 'CÓDIGO DO CUPOM'))),
                  const SizedBox(width: 10),
                  ElevatedButton(
                      onPressed: _checking ? null : _check,
                      style: ElevatedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 16, vertical: 15),
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(12))),
                      child: _checking
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                  color: Colors.white, strokeWidth: 2))
                          : const Text('Verificar',
                              style: TextStyle(fontWeight: FontWeight.w700))),
                ]),
                if (_err != null) ...[
                  const SizedBox(height: 8),
                  Text(_err!,
                      style: const TextStyle(
                          color: AppColors.error,
                          fontSize: 12,
                          fontWeight: FontWeight.w600))
                ],
                if (_found != null) ...[
                  const SizedBox(height: 12),
                  Container(
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                          color: AppColors.secondary.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                              color: AppColors.secondary.withOpacity(0.3))),
                      child: Row(children: [
                        const Text('🎉', style: TextStyle(fontSize: 24)),
                        const SizedBox(width: 10),
                        Expanded(
                            child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                              Text(_found!.description,
                                  style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 13,
                                      color: AppColors.secondary)),
                              Text('Desconto: ${_found!.label}',
                                  style: const TextStyle(
                                      fontSize: 12,
                                      color: AppColors.textMedium))
                            ]))
                      ]))
                ],
              ])),
          const SizedBox(height: 20),
          const SecHeader(title: '🎁 Cupons disponíveis'),
          const SizedBox(height: 12),
          if (DemoData.allow)
            for (final c in _demo) _CouponCard(coupon: c)
          else
            const EmptyState(
                emoji: '🎟️',
                title: 'Sem cupons listados',
                subtitle: 'Digite um código acima para validar'),
        ]),
      );
}

class _CouponCard extends StatelessWidget {
  final CouponModel coupon;
  const _CouponCard({required this.coupon});
  @override
  Widget build(BuildContext context) => Container(
        margin: const EdgeInsets.only(bottom: 12),
        decoration: AppDecorations.card(r: 18),
        child: Padding(
            padding: const EdgeInsets.all(18),
            child: Row(children: [
              Container(
                  padding: const EdgeInsets.all(14),
                  decoration:
                      AppDecorations.gradient(AppGradients.primary, r: 14),
                  child: Text(coupon.label,
                      style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w900,
                          fontSize: 18))),
              const SizedBox(width: 14),
              Expanded(
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                    Text(coupon.code,
                        style: const TextStyle(
                            fontWeight: FontWeight.w900,
                            fontSize: 16,
                            color: AppColors.primary,
                            letterSpacing: 1)),
                    const SizedBox(height: 4),
                    Text(coupon.description,
                        style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textMedium,
                            height: 1.4)),
                    if (coupon.minValue != null)
                      Text('Mín. ${PaySvc.fmt(coupon.minValue!)}',
                          style: const TextStyle(
                              fontSize: 11, color: AppColors.textLight)),
                    const SizedBox(height: 8),
                    Text('Válido até ${fmtDate(coupon.expiresAt)}',
                        style: TextStyle(
                            fontSize: 11,
                            color: coupon.isValid
                                ? AppColors.secondary
                                : AppColors.error,
                            fontWeight: FontWeight.w600)),
                  ])),
              GestureDetector(
                  onTap: () async {
                    try {
                      await Clipboard.setData(ClipboardData(text: coupon.code));
                      if (context.mounted) {
                        snack(context, 'Código copiado!',
                            bg: AppColors.secondary);
                      }
                    } catch (_) {
                      if (context.mounted) {
                        snack(context, 'Não foi possível copiar o código.',
                            bg: AppColors.error);
                      }
                    }
                  },
                  child: const Icon(Icons.content_copy_rounded,
                      color: AppColors.primary, size: 20)),
            ])),
      );
}

/// O despacho legado não possui fonte de ofertas, histórico, ganhos ou
/// localização autorizada. Não gera pedidos nem simula uma entrega real.
/// As reservas do marketplace são consultadas em seu fluxo próprio.
class DeliveryScreen extends StatefulWidget {
  const DeliveryScreen({super.key});
  @override
  State<DeliveryScreen> createState() => _DelivState();
}

class _DelivState extends State<DeliveryScreen> {
  int _tab = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: AppColors.background,
        body: CustomScrollView(slivers: [
          SliverToBoxAdapter(
            child: GradHeader(
              gradient: AppGradients.delivery,
              child: Column(children: [
                Row(children: [
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('EntregaConecta',
                          style: TextStyle(color: Colors.white,
                            fontWeight: FontWeight.w900, fontSize: 22)),
                        Text('Disponibilidade de entregas',
                          style: TextStyle(color: Colors.white70, fontSize: 12)),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Voltar',
                    onPressed: () => Navigator.maybePop(context),
                    icon: const Icon(Icons.arrow_back_ios_new_rounded,
                      color: Colors.white),
                  ),
                ]),
                const SizedBox(height: 14),
                TogglePills(
                  options: const ['Receber', 'Entregar', 'Histórico'],
                  selected: _tab,
                  onSelect: (i) => setState(() => _tab = i),
                  activeColor: AppColors.delivery,
                ),
              ]),
            ),
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Container(
                decoration: AppDecorations.card(r: 18),
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Icon(_tab == 0 ? Icons.local_shipping_outlined
                        : _tab == 1 ? Icons.delivery_dining
                        : Icons.receipt_long_outlined,
                        size: 38, color: AppColors.delivery),
                    const SizedBox(height: 14),
                    Text(
                      ['Solicitação de entrega indisponível',
                       'Despacho de entregas indisponível',
                       'Histórico de entregas indisponível'][_tab],
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 18,
                        fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      ['Não há confirmação de entregadores ou cálculo de frete. Consulte suas reservas e pedidos existentes.',
                       'A disponibilidade, ofertas e ganhos ainda não podem ser confirmados. Nenhuma entrega será atribuída por esta tela.',
                       'A consulta de entregas ainda não tem uma fonte validada. Seus pedidos existentes continuam acessíveis.'][_tab],
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: AppColors.textMedium),
                    ),
                    const SizedBox(height: 20),
                    if (_tab != 1)
                      ElevatedButton(
                        onPressed: () => Navigator.pushNamed(context, Routes.myOrders),
                        child: const Text('Meus pedidos'),
                      ),
                    if (_tab == 0)
                      OutlinedButton(
                        onPressed: () => Navigator.pushNamed(context, Routes.marketplace),
                        child: const Text('Abrir marketplace'),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ]),
      );
}

// ─────────────────────────────────────────────────────────────
// LEGAL SCREEN — Termos de Uso / Política de Privacidade (LGPD)
// ─────────────────────────────────────────────────────────────
class LegalScreen extends StatelessWidget {
  final bool isPrivacy;
  const LegalScreen({super.key, this.isPrivacy = false});

  static const _terms = '''
1. ACEITAÇÃO DOS TERMOS
Ao utilizar o Carajás 360 (plataforma do Grupo 360 Tech), você concorda com estes Termos de Uso. Caso não concorde, não utilize a plataforma.

2. DESCRIÇÃO DO SERVIÇO
O Carajás 360 é uma plataforma regional de intermediação entre clientes, prestadores de serviços e empresas, incluindo vitrine regional, solicitações de orçamento, catálogo comercial, saúde e atendimento assistido.

3. CADASTRO E VERACIDADE
O usuário deve fornecer informações verdadeiras e atualizadas. Prestadores e empresas passam por validação documental e cadastral. Contas falsas ou fraudulentas poderão ser suspensas.

4. CONTRATAÇÕES, PLANOS E PAGAMENTOS
As condições comerciais, planos e modalidades de destaque regional seguem os termos vigentes na contratação. Quando os pagamentos integrados estiverem habilitados, as regras de repasse e estorno serão informadas de forma transparente antes da confirmação.

5. CANCELAMENTOS
Cancelamentos de solicitações ou reservas podem ser realizados pelo cliente, prestador ou empresa conforme o estágio do pedido, com registro de histórico.

6. RESPONSABILIDADES
O Carajás 360 atua como plataforma de conexão regional e não executa diretamente os serviços técnicos prestados por profissionais ou empresas cadastradas.

7. CONDUTA E ISOLAMENTO
É proibido o uso da plataforma para fins ilícitos, discriminatórios, envio de solicitações abusivas ou tentativa de acesso indevido a dados de terceiros.

8. RESCISÃO
Reservamo-nos o direito de suspender ou encerrar contas que violem estes termos, preservando registros exigidos por obrigação legal.

9. ALTERAÇÕES
Estes termos podem ser atualizados periodicamente, com aviso na plataforma.
''';

  static const _privacy = '''
1. CONTROLADOR E DADOS COLETADOS
O Carajás 360 (Grupo 360 Tech) coleta nome, e-mail, telefone, CPF/CNPJ, cidade/endereço e documentos de validação estritamente necessários para operação segura da plataforma.

2. FINALIDADE
Os dados são usados para autenticação, prevenção a fraudes, verificação de identidade de prestadores e empresas, comunicação entre as partes e acompanhamento de solicitações.

3. BASE LEGAL (LGPD — LEI Nº 13.709/2018)
O tratamento de dados ocorre com fundamento na execução de contrato, cumprimento de obrigação legal/regulatória, exercício regular de direitos e consentimento do titular quando aplicável.

4. ISOLAMENTO E COMPARTILHAMENTO
Documentos de identidade são armazenados em área privada com acesso restrito ao titular e à moderação autorizada. Dados operacionais são compartilhados apenas entre as partes envolvidas em uma solicitação ou quando exigido por lei.

5. SEGURANÇA DA INFORMAÇÃO
Aplicamos criptografia em trânsito (HTTPS/TLS), regras de controle de acesso por perfil e isolamento entre empresas e usuários, além de trilhas de auditoria administrativa.

6. RETENÇÃO
Os dados são mantidos pelo período necessário às finalidades informadas ou para cumprimento de obrigações legais e fiscais.

7. SEUS DIREITOS COMO TITULAR
Você pode exercer a qualquer momento, pelo aplicativo ou pelo canal de privacidade, os direitos de confirmação, acesso, correção, portabilidade, revogação de consentimento e eliminação/anonimização de dados desnecessários.

8. COOKIES E SESSÃO
Utilizamos armazenamento local e tokens seguros apenas para autenticação, recuperação de sessão e funcionamento do aplicativo (PWA/mobile), sem venda de dados a terceiros.

9. CONTATO DO ENCARREGADO (DPO)
Solicitações sobre privacidade e LGPD podem ser enviadas para privacidade@grupo360tech.com.br ou pela Central de Ajuda do aplicativo.
''';

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(
            title:
                Text(isPrivacy ? 'Política de Privacidade' : 'Termos de Uso')),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child:
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              decoration: AppDecorations.gradient(
                  isPrivacy ? AppGradients.primary : AppGradients.dark,
                  r: 18),
              padding: const EdgeInsets.all(18),
              child: Row(children: [
                Text(isPrivacy ? '🔏' : '📄',
                    style: const TextStyle(fontSize: 32)),
                const SizedBox(width: 12),
                Expanded(
                    child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                      Text(
                          isPrivacy
                              ? 'Política de Privacidade'
                              : 'Termos de Uso',
                          style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              fontSize: 16)),
                      const SizedBox(height: 2),
                      const Text('Carajás 360 · Grupo 360 Tech · Dezembro de 2026',
                          style:
                              TextStyle(color: Colors.white70, fontSize: 11)),
                    ])),
              ]),
            ),
            const SizedBox(height: 20),
            Text(
              (isPrivacy ? _privacy : _terms).trim(),
              style: const TextStyle(
                  fontSize: 13, color: AppColors.textMedium, height: 1.7),
            ),
            const SizedBox(height: 30),
          ]),
        ),
      );
}

// ─────────────────────────────────────────────────────────────
// REFERRAL SCREEN — Indique e ganhe (convide amigos)
// Gera um código de indicação a partir do uid, permite copiar e
// compartilhar. O crédito é concedido quando o convidado se
// cadastra usando o código (validado no cadastro / Cloud Function).
// ─────────────────────────────────────────────────────────────
class ReferralScreen extends StatelessWidget {
  const ReferralScreen({super.key});

  String get _code {
    final uid = AuthService.uid ?? '';
    if (uid.isEmpty) return 'CONECTA';
    // Código curto, legível e determinístico a partir do uid.
    return 'SC${uid.substring(0, uid.length >= 6 ? 6 : uid.length).toUpperCase()}';
  }

  String get _shareMessage =>
      'Baixe o Carajás 360 e use meu código $_code no cadastro. '
      'Você ganha R\$ 10 no primeiro serviço e eu também! 🎉';

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Indique e ganhe')),
        body: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(children: [
              SvgPicture.asset(AppAssets.ilConvideAmigos, height: 200),
              const SizedBox(height: 24),
              const Text('Convide amigos e ganhem juntos',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
              const SizedBox(height: 8),
              const Text(
                  'A cada amigo que se cadastrar com o seu código e concluir o primeiro serviço, vocês dois ganham R\$ 10 de cashback na carteira.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                      fontSize: 13, color: AppColors.textLight, height: 1.5)),
              const SizedBox(height: 28),
              Container(
                decoration:
                    AppDecorations.gradient(AppGradients.primary, r: 18),
                padding:
                    const EdgeInsets.symmetric(vertical: 20, horizontal: 24),
                child: Column(children: [
                  const Text('Seu código',
                      style: TextStyle(color: Colors.white70, fontSize: 12)),
                  const SizedBox(height: 6),
                  Text(_code,
                      style: const TextStyle(
                          color: Colors.white,
                          fontSize: 30,
                          fontWeight: FontWeight.w900,
                          letterSpacing: 3)),
                  const SizedBox(height: 14),
                  Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                    _miniBtn(Icons.copy_rounded, 'Copiar', () {
                      Clipboard.setData(ClipboardData(text: _code));
                      snack(context, '✅ Código copiado!',
                          bg: AppColors.secondary);
                    }),
                    const SizedBox(width: 12),
                    _miniBtn(Icons.share_rounded, 'Compartilhar',
                        () => Share.share(_shareMessage)),
                  ]),
                ]),
              ),
              const SizedBox(height: 24),
              _step('1', 'Compartilhe seu código com amigos'),
              _step('2', 'Eles se cadastram e usam o código'),
              _step('3', 'Vocês dois ganham R\$ 10 após o 1º serviço'),
            ])),
      );

  Widget _miniBtn(IconData icon, String label, VoidCallback onTap) =>
      GestureDetector(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          decoration: BoxDecoration(
              color: Colors.white.withOpacity(0.18),
              borderRadius: BorderRadius.circular(12)),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, color: Colors.white, size: 18),
            const SizedBox(width: 6),
            Text(label,
                style: const TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                    fontSize: 13))
          ]),
        ),
      );

  Widget _step(String n, String text) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(children: [
          Container(
              width: 30,
              height: 30,
              decoration: const BoxDecoration(
                  color: AppColors.secondary, shape: BoxShape.circle),
              alignment: Alignment.center,
              child: Text(n,
                  style: const TextStyle(
                      color: Colors.white, fontWeight: FontWeight.w800))),
          const SizedBox(width: 14),
          Expanded(
              child: Text(text,
                  style: const TextStyle(
                      fontSize: 14, fontWeight: FontWeight.w500))),
        ]),
      );
}

