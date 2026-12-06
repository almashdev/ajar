import { isCrawler } from '@almash/kit/src/security/bot-shield.ts';

/** A request that is not a person in a browser: a crawler, a script or a headless browser. Sponsored listings never
 *  count an impression or charge a click for one. */
export const isBotAgent = (ua: string | null | undefined): boolean =>
  !ua || ua.length < 20 || isCrawler(ua) || /HeadlessChrome|PhantomJS|python|curl|wget|Go-http-client|axios|node-fetch|undici|okhttp|Java\/|libwww|httpclient|scrapy|preview|monitor|uptime/i.test(ua);
