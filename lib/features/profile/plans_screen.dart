import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../../core/constants/app_constants.dart';
import '../../core/theme/app_colors.dart';
import '../../shared/models/models.dart';
import '../../shared/services/firebase_service.dart';
import '../../shared/widgets/c360_nav.dart';
import '../../shared/widgets/c360_ui.dart';

/// Modalidade comercial configurável do Carajás 360.
/// Sem preços definitivos nem cobrança real até autorização comercial.
class CommercialPlanSpec {
  final String id;
  final PlanTier? tier;
  final String name;
  final String badge;
  final String summary;
  final List<String> features;
  final IconData icon;
  final bool highlight;

  const CommercialPlanSpec({
    required this.id,
    this.tier,
    required this.name,
    required this.badge,
    required this.summary,
    required this.features,
    required this.icon,
    this.highlight = false,
  });
}

/// Catálogo padrão das 5 modalidades comerciais (configuráveis via `config/commercialPlans`).
const List<CommercialPlanSpec> kDefaultCommercialPlans = [
  CommercialPlanSpec(
    id: 'free',
    tier: PlanTier.free,
    name: 'Gratuito',
    badge: 'Entrada',
    summary: 'Presença inicial na plataforma regional sem custo de adesão.',
    icon: Icons.person_outline_rounded,
    features: [
      'Cadastro na vitrine regional Carajás 360',
      'Recebimento de solicitações de orçamento',
      'Chat e acompanhamento de pedidos',
      'Avaliações e reputação pública',
    ],
  ),
  CommercialPlanSpec(
    id: 'professional',
    tier: PlanTier.professional,
    name: 'Profissional',
    badge: 'Autônomos',
    summary: 'Para prestadores que buscam maior visibilidade e gestão ativa.',
    icon: Icons.handyman_rounded,
    features: [
      'Destaque aprimorado nas buscas por categoria',
      'Catálogo completo de serviços e portfólio',
      'Agenda integrada e notificações prioritárias',
      'Indicadores operacionais no painel do prestador',
    ],
  ),
  CommercialPlanSpec(
    id: 'corporate',
    tier: PlanTier.corporate,
    name: 'Empresarial',
    badge: 'Empresas',
    summary: 'Estrutura dedicada para empresas, equipes, filiais e loja regional.',
    icon: Icons.business_center_rounded,
    features: [
      'Painel empresarial com gestão de equipe e filiais',
      'Vitrine comercial e catálogo de produtos/serviços',
      'Gestão de contratos e reservas comerciais',
      'Múltiplas categorias de atuação regional',
    ],
  ),
  CommercialPlanSpec(
    id: 'premium',
    tier: PlanTier.premium,
    name: 'Premium',
    badge: 'Completo',
    summary: 'Máxima prioridade operacional e recursos avançados do ecossistema.',
    icon: Icons.workspace_premium_rounded,
    highlight: true,
    features: [
      'Prioridade máxima nas buscas e recomendações',
      'Recursos avançados de gestão e suporte prioritário',
      'Preparado para assistência futura da 360 AI',
      'Relatórios de desempenho comercial',
    ],
  ),
  CommercialPlanSpec(
    id: 'regional_ads',
    name: 'Publicidade e destaque regional',
    badge: 'Mídia Regional',
    summary: 'Espaços patrocinados, ofertas e campanhas para alcance em Carajás.',
    icon: Icons.campaign_rounded,
    features: [
      'Banners e vitrine em destaque na página inicial',
      'Cupons e ofertas promocionais regionais',
      'Segmentação por cidade e categoria',
      'Formato e condições definidos diretamente com o comercial',
    ],
  ),
];

class PlansScreen extends StatelessWidget {
  const PlansScreen({super.key});

  Stream<Map<String, dynamic>> _commercialConfigStream() {
    return c360Stream(() => FirebaseFirestore.instance
        .collection('config')
        .doc('commercialPlans')
        .snapshots()
        .map((s) => s.data() ?? const <String, dynamic>{}));
  }

  List<CommercialPlanSpec> _resolveSpecs(Map<String, dynamic> remote) {
    final raw = remote['plans'];
    if (raw is! Map) return kDefaultCommercialPlans;
    return kDefaultCommercialPlans.map((base) {
      final entry = raw[base.id];
      if (entry is! Map) return base;
      final features = entry['features'] is List
          ? (entry['features'] as List)
              .map((e) => e.toString().trim())
              .where((e) => e.isNotEmpty)
              .toList()
          : base.features;
      return CommercialPlanSpec(
        id: base.id,
        tier: base.tier,
        name: (entry['name'] as String?)?.trim().isNotEmpty == true
            ? (entry['name'] as String).trim()
            : base.name,
        badge: (entry['badge'] as String?)?.trim().isNotEmpty == true
            ? (entry['badge'] as String).trim()
            : base.badge,
        summary: (entry['summary'] as String?)?.trim().isNotEmpty == true
            ? (entry['summary'] as String).trim()
            : base.summary,
        features: features.isEmpty ? base.features : features,
        icon: base.icon,
        highlight: entry['highlight'] is bool
            ? entry['highlight'] as bool
            : base.highlight,
      );
    }).toList();
  }

  @override
  Widget build(BuildContext context) {
    final uid = c360Uid();
    return ColoredBox(
      color: AppColors.background,
      child: StreamBuilder<Map<String, dynamic>>(
        stream: _commercialConfigStream(),
        builder: (_, configSnap) {
          final specs = _resolveSpecs(configSnap.data ?? const {});
          return StreamBuilder<UserModel?>(
            stream: uid != null
                ? c360Stream(() => FS.userStream(uid))
                : const Stream.empty(),
            builder: (_, userSnap) {
              final currentPlan = userSnap.data?.plan ?? PlanTier.free;
              return ListView(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 28),
                children: [
                  const C360PageBanner(
                    icon: Icons.workspace_premium_rounded,
                    title: 'Planos e Destaque Regional',
                    subtitle:
                        'Modalidades comerciais configuráveis do Carajás 360. Valores e contratação não estão ativos nesta fase de homologação.',
                  ),
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: AppColors.chipYellowBg,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: AppColors.yellowDeep.withValues(alpha: 0.35),
                      ),
                    ),
                    child: const Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.info_outline_rounded,
                            color: AppColors.chipYellowFg, size: 20),
                        SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            'Condições comerciais sob consulta. Nenhuma cobrança automática é realizada pelo aplicativo.',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: AppColors.chipYellowFg,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  for (final spec in specs) ...[
                    _PlanModalCard(
                      spec: spec,
                      isCurrent: uid != null &&
                          spec.tier != null &&
                          spec.tier == currentPlan,
                      onContact: () =>
                          Navigator.pushNamed(context, Routes.support),
                    ),
                    const SizedBox(height: 12),
                  ],
                  const SizedBox(height: 6),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton.icon(
                      onPressed: () =>
                          Navigator.pushNamed(context, Routes.support),
                      icon: const Icon(Icons.support_agent_rounded),
                      label: const Text('Solicitar proposta comercial'),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Center(
                    child: TextButton(
                      onPressed: () =>
                          Navigator.pushNamed(context, Routes.companyProfile),
                      child: const Text('Acessar Painel Empresarial'),
                    ),
                  ),
                ],
              );
            },
          );
        },
      ),
    );
  }
}

class _PlanModalCard extends StatelessWidget {
  final CommercialPlanSpec spec;
  final bool isCurrent;
  final VoidCallback onContact;

  const _PlanModalCard({
    required this.spec,
    required this.isCurrent,
    required this.onContact,
  });

  @override
  Widget build(BuildContext context) {
    final borderColor = isCurrent
        ? AppColors.primary
        : (spec.highlight ? AppColors.yellowDeep : AppColors.border);
    return Container(
      decoration: BoxDecoration(
        color: AppColors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: borderColor,
          width: isCurrent || spec.highlight ? 1.8 : 1,
        ),
        boxShadow: [
          BoxShadow(
            color: AppColors.navy.withValues(alpha: 0.05),
            blurRadius: 12,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: spec.highlight
                      ? AppColors.chipYellowBg
                      : AppColors.primarySoft,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(
                  spec.icon,
                  color: spec.highlight
                      ? AppColors.chipYellowFg
                      : AppColors.primary,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      spec.name,
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 16,
                        color: AppColors.textDark,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      spec.id == 'free'
                          ? 'Sem taxa de adesão'
                          : 'Condições comerciais sob definição',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: AppColors.textLight,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                decoration: BoxDecoration(
                  color: isCurrent
                      ? AppColors.primary
                      : (spec.highlight
                          ? AppColors.chipYellowBg
                          : AppColors.surfaceMuted),
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Text(
                  isCurrent ? 'Plano atual' : spec.badge,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: isCurrent
                        ? Colors.white
                        : (spec.highlight
                            ? AppColors.chipYellowFg
                            : AppColors.primary),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Text(
            spec.summary,
            style: const TextStyle(
              fontSize: 12.5,
              color: AppColors.textMedium,
              height: 1.4,
            ),
          ),
          const SizedBox(height: 10),
          for (final item in spec.features)
            Padding(
              padding: const EdgeInsets.only(bottom: 5),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.check_circle_rounded,
                      size: 15, color: AppColors.primary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      item,
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textDark,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          if (!isCurrent) ...[
            const SizedBox(height: 10),
            Align(
              alignment: Alignment.centerRight,
              child: OutlinedButton(
                onPressed: onContact,
                child: Text(spec.id == 'regional_ads'
                    ? 'Consultar destaque'
                    : 'Falar com comercial'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
