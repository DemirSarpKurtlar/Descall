'use strict';
// Throwaway shots branch: only the admin review scene.
process.argv.push('--port=5361');
require('../adminReview.e2e.cjs');
