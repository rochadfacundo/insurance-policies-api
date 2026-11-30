import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../../src/config/firebaseConfig";
import { FirestorePASRepository } from "../../src/repositories/firestorePASRepository";

/**
 * Matrículas de los productores involucrados en los
 * errores de carga de códigos ATM confirmados por Mica.
 */
const MATRICULAS = [
    "100641",
    "85821",
    "103010",
    "90401"
];

/**
 * Códigos ATM involucrados en la corrección.
 *
 * Incluye tanto los códigos actualmente duplicados
 * como los nuevos códigos propios y subcódigos.
 */
const CODIGOS_ATM = [
    "12948",
    "12898",
    "11916",
    "11915",
    "13061"
];

/**
 * Audita los productores y códigos comerciales involucrados
 * en la corrección de duplicados de ATM.
 *
 * Permite verificar el estado actual de los documentos
 * y detectar posibles conflictos antes de modificar Firestore.
 *
 * Esta auditoría no realiza escrituras.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("AUDITORÍA DE CORRECCIONES ATM");
    console.log("MODO SOLO LECTURA");
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const productores = await repository.obtenerTodos();

    console.log(
        `\nProductores registrados: ${productores.length}`
    );

    console.log("\n========================================");
    console.log("PRODUCTORES INVOLUCRADOS");
    console.log("========================================");

    // Verifica la identidad y el estado comercial actual
    // de cada productor involucrado.
    for (const matricula of MATRICULAS) {

        const coincidencias = productores.filter(
            productor => productor.matricula === matricula
        );

        console.log(`\nMatrícula: ${matricula}`);
        console.log(`Coincidencias: ${coincidencias.length}`);

        console.dir(
            coincidencias.map(productor => ({
                id: productor.id,
                nombre: productor.nombre,
                matricula: productor.matricula,
                estado: productor.estado,
                vinculo: productor.vinculo,
                ejecutivaId: productor.ejecutivaId,
                tipoGestion: productor.tipoGestion,
                productorSuperiorId: productor.productorSuperiorId,
                companiasATM: productor.companias.filter(
                    compania => compania.aseguradoraId === "atm"
                ),
                particularidades: productor.particularidades
            })),
            { depth: null }
        );
    }

    console.log("\n========================================");
    console.log("TITULARIDAD DE LOS CÓDIGOS ATM");
    console.log("========================================");

    // Busca los códigos en toda la colección de productores,
    // no solamente entre los cuatro PAS involucrados.
    for (const codigo of CODIGOS_ATM) {

        const titulares = productores.flatMap(productor =>
            productor.companias
                .filter(compania =>
                    compania.aseguradoraId === "atm" &&
                    compania.codigos.some(
                        valor => valor.trim() === codigo
                    )
                )
                .map(compania => ({
                    id: productor.id,
                    nombre: productor.nombre,
                    matricula: productor.matricula,
                    estadoPAS: productor.estado,
                    estadoCodigo: compania.estado,
                    valorOriginal: compania.valorOriginal
                }))
        );

        console.log(`\nCódigo ATM: ${codigo}`);
        console.log(`Registros encontrados: ${titulares.length}`);

        if (titulares.length === 0) {

            console.log("Código no registrado en Firestore.");

        } else {

            console.table(titulares);
        }
    }

    console.log("\n========================================");
    console.log("AUDITORÍA FINALIZADA");
    console.log("========================================");
    console.log("No se realizaron escrituras en Firestore.");
}

main().catch(error => {

    console.error("\nERROR:", error);

    process.exitCode = 1;
});