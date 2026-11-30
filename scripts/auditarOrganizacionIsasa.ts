import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";

/**
 * Código comercial informado en la planilla de la organización.
 *
 * No se establece su estado comercial hasta confirmar
 * si corresponde a un código propio o a un subcódigo.
 */
interface CodigoAuditoria {
    aseguradoraId: string;
    codigo: string;
}

/**
 * Información de un productor obtenida de la planilla
 * original y de las matrículas confirmadas por Mica.
 */
interface ProductorAuditoria {
    nombre: string;
    matricula: string;
    filaOrigen: number;
    codigos: CodigoAuditoria[];
}

/**
 * Productores incluidos en la hoja Martin Isasa.
 *
 * Se excluye la fila 11 porque constituye una referencia
 * al código de organizador y no un productor independiente.
 */
const PRODUCTORES: ProductorAuditoria[] = [
    {
        nombre: "PEREZ ALBERTO MANUEL",
        matricula: "61714",
        filaOrigen: 2,
        codigos: [
            { aseguradoraId: "atm", codigo: "12041" },
            { aseguradoraId: "mercantil-andina", codigo: "14222" },
            { aseguradoraId: "rivadavia", codigo: "26837" }
        ]
    },
    {
        nombre: "MAURICIO ISASA",
        matricula: "72584",
        filaOrigen: 3,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "14154" },
            { aseguradoraId: "rio-uruguay", codigo: "16441" }
        ]
    },
    {
        nombre: "BARBARA AGUERO",
        matricula: "86101",
        filaOrigen: 4,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "14097" }
        ]
    },
    {
        nombre: "MARTIN ISASA",
        matricula: "72905",
        filaOrigen: 5,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "87664" }
        ]
    },
    {
        nombre: "LEANDRO MIÑO",
        matricula: "99951",
        filaOrigen: 6,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "95966" },
            { aseguradoraId: "digna", codigo: "40294" },
            { aseguradoraId: "rivadavia", codigo: "26358" }
        ]
    },
    {
        nombre: "LILIANA COCERES",
        matricula: "68305",
        filaOrigen: 7,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "14390" }
        ]
    },
    {
        nombre: "MONIER MARIA JOSE",
        matricula: "69742",
        filaOrigen: 8,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "86411" }
        ]
    },
    {
        nombre: "PAYA ELOY",
        matricula: "109120",
        filaOrigen: 9,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "18199" }
        ]
    },
    {
        nombre: "GRILLO LUCIANO",
        matricula: "92954",
        filaOrigen: 10,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "98913" }
        ]
    },
    {
        nombre: "OLMEDO JARA JULIA",
        matricula: "102454",
        filaOrigen: 12,
        codigos: [
            { aseguradoraId: "mercantil-andina", codigo: "97699" }
        ]
    },
    {
        nombre: "ROMINA GISELE REYNE",
        matricula: "101667",
        filaOrigen: 13,

        // Rivadavia figura como pendiente, sin código informado.
        codigos: []
    }
];

/**
 * Normaliza un nombre para comparar productores
 * independientemente de los acentos, las mayúsculas
 * y el orden de sus nombres y apellidos.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .toUpperCase()
        .split(/\s+/)
        .sort()
        .join(" ");
}

/**
 * Audita los productores de la organización Isasa
 * contra los documentos existentes en Firestore.
 *
 * Busca coincidencias por matrícula, nombre y código
 * comercial, sin realizar modificaciones en la base.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("AUDITORÍA ORGANIZACIÓN ISASA");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const existentes = await repository.obtenerTodos();

    console.log(`\nProductores en Firestore: ${existentes.length}`);

    const resumen = [];

    for (const productor of PRODUCTORES) {

        console.log("\n========================================");
        console.log(productor.nombre);
        console.log(`Matrícula: ${productor.matricula}`);
        console.log(`Fila Excel: ${productor.filaOrigen}`);
        console.log("========================================");

        // La matrícula es el principal criterio de identificación.
        const porMatricula = existentes.filter(
            pas => pas.matricula === productor.matricula
        );

        // La búsqueda por nombre permite detectar registros
        // existentes con matrícula ausente o incorrecta.
        const porNombre = existentes.filter(
            pas =>
                normalizarNombre(pas.nombre) ===
                normalizarNombre(productor.nombre)
        );

        const coincidencias = existentes.filter(
            pas =>
                porMatricula.some(item => item.id === pas.id) ||
                porNombre.some(item => item.id === pas.id)
        );

        console.log("\nCOINCIDENCIAS POR MATRÍCULA Y NOMBRE:");

        if (coincidencias.length === 0) {

            console.log("Sin coincidencias.");

        } else {

            console.dir(
                coincidencias.map(pas => ({
                    id: pas.id,
                    nombre: pas.nombre,
                    matricula: pas.matricula,
                    estado: pas.estado,
                    vinculo: pas.vinculo,
                    ejecutivaId: pas.ejecutivaId,
                    tipoGestion: pas.tipoGestion,
                    productorSuperiorId: pas.productorSuperiorId,
                    companias: pas.companias,
                    otrasCompanias: pas.otrasCompanias,
                    particularidades: pas.particularidades
                })),
                { depth: null }
            );
        }

        resumen.push({
            nombre: productor.nombre,
            matricula: productor.matricula,
            porMatricula: porMatricula.length,
            porNombre: porNombre.length,
            documentosEncontrados: coincidencias.length
        });

        // Busca todos los titulares de cada código comercial,
        // incluyendo productores ajenos a la organización.
        for (const codigo of productor.codigos) {

            console.log(
                `\nCÓDIGO: ${codigo.aseguradoraId} - ${codigo.codigo}`
            );

            const titulares = existentes.flatMap(pas =>
                pas.companias
                    .filter(compania =>
                        compania.aseguradoraId ===
                            codigo.aseguradoraId &&
                        compania.codigos.some(
                            valor => valor.trim() === codigo.codigo
                        )
                    )
                    .map(compania => ({
                        id: pas.id,
                        nombre: pas.nombre,
                        matricula: pas.matricula,
                        estadoPAS: pas.estado,
                        estadoCodigo: compania.estado,
                        ejecutivaId: pas.ejecutivaId,
                        productorSuperiorId: pas.productorSuperiorId
                    }))
            );

            if (titulares.length === 0) {

                console.log("Código no registrado en Firestore.");

            } else {

                console.table(titulares);
            }
        }
    }

    console.log("\n========================================");
    console.log("RESUMEN DE COINCIDENCIAS");
    console.log("========================================");

    console.table(resumen);

    console.table({
        productoresAuditados: PRODUCTORES.length,

        encontrados: resumen.filter(
            item => item.documentosEncontrados > 0
        ).length,

        sinCoincidencias: resumen.filter(
            item => item.documentosEncontrados === 0
        ).length,

        coincidenciasMultiples: resumen.filter(
            item => item.documentosEncontrados > 1
        ).length,

        codigosAuditados: PRODUCTORES.reduce(
            (total, productor) => total + productor.codigos.length,
            0
        )
    });

    console.log("\nNo se realizaron escrituras en Firestore.");
}

main().catch(error => {

    console.error("\nERROR:", error);

    process.exitCode = 1;
});