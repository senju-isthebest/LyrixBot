const config = {
  Panel: {
    title: 'تقديم الإدارة',
    description: 'اضغط على الزر أدناه للتقديم',
    image: null,
    color: 0x2f3136,
  },

  PublicResultsChannelId: '',

  Types: {
     edara: {
      label: 'إدارة',
      buttonLabel: 'ادارة',
      modalTitle: 'تقديم ادارة',
      questions: [
        { id: 'question1', label: 'اسمك؟' },
        { id: 'question2', label: 'عمرك؟' },
        { id: 'question3', label: 'بلدك؟' },
        { id: 'question4', label: 'خبراتك؟' },
        { id: 'question5', label: 'مدة تفاعلك؟' },
        { id: 'question6', label: 'ما الذي يميزك؟' },
      ],
      ChannelLog: '',
      RoleId: []
    },
  },
};

const { getConfig } = require('./configResolver');

function getResultsChannelId(guildId) {
  return getConfig(guildId, 'APPLY_RESULTS_CHANNEL_ID') || config.PublicResultsChannelId;
}

function getReviewChannelId(guildId, typeKey) {
  return getConfig(guildId, 'APPLY_REVIEW_CHANNEL_ID') || config.Types[typeKey]?.ChannelLog;
}

function getApprovedRoleIds(guildId, typeKey) {
  const override = getConfig(guildId, 'APPLY_APPROVED_ROLE_IDS');
  if (Array.isArray(override) && override.length > 0) return override;
  const fallback = config.Types[typeKey]?.RoleId;
  return Array.isArray(fallback) ? fallback : (fallback ? [fallback] : []);
}

module.exports = Object.assign(config, { getResultsChannelId, getReviewChannelId, getApprovedRoleIds });
