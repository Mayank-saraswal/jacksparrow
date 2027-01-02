import dynamic from "next/dynamic";
import Head from "next/head";
import { gate } from "../owner/request.mjs";
import { checkInstance } from "../owner/auth.mjs";
const Room = dynamic(() => import("../owner/client.jsx"), { ssr: false });
export async function getServerSideProps({ req, res, query }) {
  try {
    const ctx = gate(req, res, true);
    if (Object.keys(query).length) throw Error();
    await checkInstance(ctx, AbortSignal.timeout(4000));
    return {
      props: {
        pk: ctx.pk,
        origin: ctx.origin,
        revision: ctx.p.revision,
        expires: ctx.p.expires,
      },
    };
  } catch {
    res.statusCode = 403;
    return { props: { closed: true } };
  }
}
export default function Index(scope) {
  if (scope.closed) return <p>Private test unavailable.</p>;
  return (
    <>
      <Head>
        <title>Hedwigs · Owner test</title>
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual"
        />
      </Head>
      <div id="root">
        <Room {...scope} />
      </div>
    </>
  );
}
