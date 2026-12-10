/** One small, explicitly requested synthetic JEV connectivity test. */
import {testJev} from '#server/services/skillFitService'

export default defineEventHandler(async () => testJev())
