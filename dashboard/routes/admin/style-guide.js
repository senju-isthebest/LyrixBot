'use strict';
module.exports = function registerAdminRoutes(router) {
  router.get('/admin/style-guide', (req, res) => {
    res.render('admin/style-guide', {
      title: res.locals.t('nav.styleGuide'),
      colorTokens: ['--accent-1', '--accent-2', '--accent-3', '--success', '--warning', '--danger', '--text-1', '--text-2', '--bg-0', '--bg-1'],
      spaceTokens: ['--space-1', '--space-2', '--space-3', '--space-4', '--space-5', '--space-6'],
    });
  });
};
