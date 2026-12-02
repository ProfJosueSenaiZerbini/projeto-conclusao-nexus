const { executarQuery } = require("../db/dbConnect");

const esperar = ms => new Promise(resolve => setTimeout(resolve, ms));

async function buscarEndereco(local) {
    const rua = (local.endereco || "")
        .replace(/^R\.\s*/i, "Rua ")
        .replace(/^Av\.\s*/i, "Avenida ");

    const consultas = [
        [rua, local.bairro, local.cidade, local.estado, "Brasil"],
        [rua, local.cidade, local.estado, "Brasil"],
        [local.bairro, local.cidade, local.estado, "Brasil"]
    ];

    for (const partes of consultas) {
        const endereco = partes.filter(Boolean).join(", ");
        const url = new URL("https://nominatim.openstreetmap.org/search");

        url.searchParams.set("q", endereco);
        url.searchParams.set("format", "jsonv2");
        url.searchParams.set("limit", "1");
        url.searchParams.set("countrycodes", "br");

        const resposta = await fetch(url, {
            headers: { "User-Agent": "SafeZone-TCC/1.0" }
        });

        if (!resposta.ok) {
            console.log("Falha HTTP:", resposta.status);
            continue;
        }

        const resultados = await resposta.json();

        if (resultados.length > 0) {
            return {
                latitude: Number(resultados[0].lat),
                longitude: Number(resultados[0].lon),
                enderecoEncontrado: resultados[0].display_name
            };
        }

        await esperar(1100);
    }

    return null;
}

async function geocodificar() {
    const locais = await executarQuery(`
        SELECT idLocalizacao, endereco, bairro, cidade, estado
        FROM LOCALIZACAO
        WHERE latitude IS NULL OR longitude IS NULL
    `);

    console.log("Localizações pendentes:", locais.length);

    for (const local of locais) {
        try {
            const resultado = await buscarEndereco(local);

            if (!resultado) {
                console.log("Não encontrado:", local.endereco, local.cidade);
                continue;
            }

            await executarQuery(`
                UPDATE LOCALIZACAO
                SET latitude = ?, longitude = ?
                WHERE idLocalizacao = ?
            `, [
                resultado.latitude,
                resultado.longitude,
                local.idLocalizacao
            ]);

            console.log("Coordenadas salvas:", resultado.enderecoEncontrado);

        } catch (erro) {
            console.error("Erro:", erro.message);
        }

        await esperar(1100);
    }

    console.log("Processo finalizado!");
    process.exit(0);
}

geocodificar().catch(erro => {
    console.error(erro);
    process.exit(1);
});
