const { executarQuery } = require("../db/dbConnect");

const esperar = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

let filaGeocodificacao = Promise.resolve();

// Expande abreviações comuns dos endereços.
function normalizarEndereco(endereco) {
    return endereco
        .replace(/^R\.\s*/i, "Rua ")
        .replace(/^Av\.\s*/i, "Avenida ")
        .replace(/^Al\.\s*/i, "Alameda ")
        .replace(/^Tv\.\s*/i, "Travessa ")
        .replace(/\s+/g, " ")
        .trim();
}

async function buscarCoordenadas(local) {
    const rua = normalizarEndereco(local.endereco || "");

    // Primeira tentativa: endereço completo.
    // Segunda tentativa: endereço sem número.
    const consultas = [
        [
            rua,
            local.bairro,
            local.cidade,
            local.estado,
            "Brasil"
        ],
        [
            rua.replace(/,\s*\d+.*$/, "").replace(/\s+\d+$/, ""),
            local.bairro,
            local.cidade,
            local.estado,
            "Brasil"
        ]
    ];

    for (const partes of consultas) {
        const endereco = partes
            .filter(Boolean)
            .join(", ");

        const url = new URL(
            "https://nominatim.openstreetmap.org/search"
        );

        url.searchParams.set("q", endereco);
        url.searchParams.set("format", "jsonv2");
        url.searchParams.set("limit", "1");
        url.searchParams.set("countrycodes", "br");
        url.searchParams.set("addressdetails", "1");

        const resposta = await fetch(url, {
            headers: {
                "User-Agent": "SafeZone-TCC/1.0"
            }
        });

        if (!resposta.ok) {
            throw new Error(
                `Erro Nominatim: HTTP ${resposta.status}`
            );
        }

        const resultados = await resposta.json();

        if (resultados.length > 0) {
            const latitude = Number(resultados[0].lat);
            const longitude = Number(resultados[0].lon);

            if (
                Number.isFinite(latitude) &&
                Number.isFinite(longitude) &&
                latitude >= -90 &&
                latitude <= 90 &&
                longitude >= -180 &&
                longitude <= 180
            ) {
                return {
                    latitude,
                    longitude,
                    enderecoEncontrado: resultados[0].display_name,
                    consultaCompleta: consultas.indexOf(partes) === 0
                };
            }
        }

        await esperar(1100);
    }

    return null;
}

async function consultarCoordenadas(idLocalizacao) {
    const locais = await executarQuery(
        `SELECT
            idLocalizacao,
            endereco,
            bairro,
            cidade,
            estado,
            latitude,
            longitude
         FROM LOCALIZACAO
         WHERE idLocalizacao = ?`,
        [idLocalizacao]
    );

    if (locais.length === 0) {
        throw new Error("Localização não encontrada.");
    }

    const local = locais[0];

    if (
        local.latitude != null &&
        local.longitude != null
    ) {
        return;
    }

    const resultado = await buscarCoordenadas(local);

    if (!resultado) {
        console.log(
            "Endereço não encontrado:",
            local.endereco,
            local.cidade
        );
        return;
    }

    await executarQuery(
        `UPDATE LOCALIZACAO
         SET latitude = ?, longitude = ?
         WHERE idLocalizacao = ?`,
        [
            resultado.latitude,
            resultado.longitude,
            idLocalizacao
        ]
    );

    console.log(
        resultado.consultaCompleta
            ? "Endereço localizado:"
            : "Localização aproximada da rua:",
        resultado.enderecoEncontrado
    );

    return resultado;
}

function geocodificarLocalizacao(idLocalizacao) {
    const tarefa = filaGeocodificacao.then(async () => {
        try {
            return await consultarCoordenadas(idLocalizacao);
        } finally {
            await esperar(1100);
        }
    });

    filaGeocodificacao = tarefa.catch(() => {});

    return tarefa;
}

module.exports = {
    geocodificarLocalizacao
};
