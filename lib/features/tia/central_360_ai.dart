import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';

/// Módulos preparados para integração futura com a 360 AI (Grupo 360 Tech).
/// A IA real permanece desativada até autorização explícita.
class Central360AiModule {
  final String id;
  final String title;
  final String subtitle;
  final IconData icon;

  const Central360AiModule({
    required this.id,
    required this.title,
    required this.subtitle,
    required this.icon,
  });
}

const List<Central360AiModule> kCentral360AiModules = [
  Central360AiModule(
    id: 'automated_support',
    title: 'Atendimento automatizado',
    subtitle: 'Triagem inicial de clientes, prestadores e empresas com encaminhamento humano.',
    icon: Icons.support_agent_rounded,
  ),
  Central360AiModule(
    id: 'business_recommendation',
    title: 'Recomendação de empresas e serviços',
    subtitle: 'Sugestões por categoria, cidade e reputação real cadastrada.',
    icon: Icons.recommend_rounded,
  ),
  Central360AiModule(
    id: 'commercial_ad_creation',
    title: 'Criação de anúncios comerciais',
    subtitle: 'Apoio na criação de ofertas e campanhas regionais mediante aprovação.',
    icon: Icons.campaign_rounded,
  ),
  Central360AiModule(
    id: 'provider_assistance',
    title: 'Assistência aos prestadores',
    subtitle: 'Organização de propostas, respostas e perfil comercial.',
    icon: Icons.handyman_rounded,
  ),
  Central360AiModule(
    id: 'regional_info_organization',
    title: 'Organização de informações regionais',
    subtitle: 'Base de conhecimento e curadoria de serviços em Carajás.',
    icon: Icons.map_rounded,
  ),
];

class Central360AiStatusCard extends StatelessWidget {
  final bool enabled;
  const Central360AiStatusCard({super.key, this.enabled = false});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(top: 16),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.hub_rounded, color: AppColors.primary, size: 20),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'Integração Modular 360 AI | Grupo 360 Tech',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: enabled ? AppColors.chipGreenBg : AppColors.chipYellowBg,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  enabled ? 'Autorizada' : 'Desativada',
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: enabled
                        ? AppColors.chipGreenFg
                        : AppColors.chipYellowFg,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          const Text(
            'Estrutura preparada para acoplamento futuro da central de IA. Nenhuma inferência externa é executada até autorização expressa.',
            style: TextStyle(fontSize: 11.5, color: AppColors.textLight),
          ),
          const SizedBox(height: 10),
          for (final m in kCentral360AiModules)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(m.icon, size: 16, color: AppColors.primary),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(m.title,
                            style: const TextStyle(
                                fontWeight: FontWeight.w700, fontSize: 12)),
                        Text(m.subtitle,
                            style: const TextStyle(
                                fontSize: 11, color: AppColors.textLight)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
