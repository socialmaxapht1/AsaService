// تعیین اجرای این فانکشن در Edge Runtime (مثلا Vercel Edge)
export const config = { runtime: "edge" };

// خواندن دامنه مقصد از Environment Variable و حذف / انتهایی اگر وجود داشته باشد
const TARGET_BASE = (process.env.TARGET_DOMAIN || "").replace(/\/$/, "");

// لیست هدرهایی که نباید به سرور مقصد ارسال شوند (به دلایل امنیتی/سازگاری)
const STRIP_HEADERS = new Set([
  "host",
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "forwarded",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-forwarded-port",
]);

// هندلر اصلی درخواست
export default async function handler(req) {

  // اگر دامنه مقصد تنظیم نشده باشد، خطای 500 برگردان
  if (!TARGET_BASE) {
    return new Response("Misconfigured: TARGET_DOMAIN is not set", { status: 500 });
  }

  try {
    // پیدا کردن مسیر بعد از دامنه در URL ورودی
    const pathStart = req.url.indexOf("/", 8);

    // ساخت URL مقصد (ترکیب دامنه مقصد + مسیر درخواست)
    const targetUrl =
      pathStart === -1 ? TARGET_BASE + "/" : TARGET_BASE + req.url.slice(pathStart);

    // ساخت هدرهای خروجی برای ارسال به سرور مقصد
    const out = new Headers();

    // متغیر برای نگه داشتن IP واقعی کلاینت
    let clientIp = null;

    // پردازش تمام هدرهای ورودی
    for (const [k, v] of req.headers) {

      // حذف هدرهای ممنوع
      if (STRIP_HEADERS.has(k)) continue;

      // حذف هدرهای مخصوص Vercel
      if (k.startsWith("x-vercel-")) continue;

      // گرفتن IP واقعی از x-real-ip
      if (k === "x-real-ip") {
        clientIp = v;
        continue;
      }

      // اگر x-forwarded-for بود و هنوز IP نداریم، ذخیره کن
      if (k === "x-forwarded-for") {
        if (!clientIp) clientIp = v;
        continue;
      }

      // انتقال سایر هدرها به درخواست خروجی
      out.set(k, v);
    }

    // اگر IP کلاینت مشخص شد، به هدر خروجی اضافه کن
    if (clientIp) out.set("x-forwarded-for", clientIp);

    // متد درخواست (GET, POST, ...)
    const method = req.method;

    // آیا این متد بدنه (body) دارد یا نه
    const hasBody = method !== "GET" && method !== "HEAD";

    // ارسال درخواست به سرور مقصد
    return await fetch(targetUrl, {
      method,
      headers: out,
      body: hasBody ? req.body : undefined, // فقط اگر بدنه دارد ارسال شود
      duplex: "half", // برای استریم در Edge Runtime
      redirect: "manual", // جلوگیری از دنبال کردن خودکار ریدایرکت
    });

  } catch (err) {
    // لاگ خطا در سرور
    console.error("relay error:", err);

    // پاسخ خطا به کلاینت
    return new Response("Bad Gateway: Tunnel Failed", { status: 502 });
  }
}