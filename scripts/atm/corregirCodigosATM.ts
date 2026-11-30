import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../../src/config/firebaseConfig";
import { FirestorePASRepository } from "../../src/repositories/firestorePASRepository";
import { PAS } from "../../src/models/pas";
import { CodigoAseguradora } from "../../src/models/aseguradora";
import {
    PASVersionado,
    PlanMigracionPAS
} from "../../src/models/migracionPAS";
import { esPASValido } from "../../src/validators/pasValidator";

const APLICAR = process.argv.includes("--aplicar");

const ASEGURADORA_ID = "atm";

/**
 * Titularidad esperada antes de realizar las correcciones.
 *
 * Los códigos nuevos deben encontrarse libres en toda
 * la colección de productores.
 */
const TITULARIDAD_ACTUAL: Record<string, string[]> = {
    "12948": ["excel-mat-100641", "excel-mat-85821"],
    "11916": ["excel-mat-103010", "excel-mat-90401"],
    "12898": [],
    "11915": [],
    "13061": []
};

/**
 * Titularidad esperada después de aplicar las correcciones
 * comerciales confirmadas el 30/11/2026.
 */
const TITULARIDAD_ESPERADA: Record<string, string[]> = {
    "12948": ["excel-mat-100641"],
    "11916": ["excel-mat-103010"],
    "12898": ["excel-mat-85821"],
    "11915": ["excel-mat-90401"],
    "13061": ["excel-mat-90401"]
};

/**
 * Identificación de los productores involucrados.
 *
 * Permite verificar que los documentos correspondan
 * a las matrículas previamente auditadas.
 */
const PRODUCTORES_INVOLUCRADOS = [
    {
        id: "excel-mat-100641",
        matricula: "100641",
        nombre: "SAS LUIS",
        codigoActual: "12948"
    },
    {
        id: "excel-mat-85821",
        matricula: "85821",
        nombre: "GONZALEZ ROBERTO",
        codigoActual: "12948"
    },
    {
        id: "excel-mat-103010",
        matricula: "103010",
        nombre: "AGUILAR RAMIREZ LEIDYD LORENA",
        codigoActual: "11916"
    },
    {
        id: "excel-mat-90401",
        matricula: "90401",
        nombre: "MORRE NICOLAS",
        codigoActual: "11916"
    }
];

/**
 * Obtiene los registros de ATM correspondientes
 * a un productor.
 */
function obtenerCompaniasATM(
    productor: PAS
): CodigoAseguradora[] {

    return productor.companias.filter(
        compania =>
            compania.aseguradoraId === ASEGURADORA_ID
    );
}

/**
 * Verifica la identidad, el estado y los códigos actuales
 * de los productores involucrados.
 *
 * Cancela la operación si los documentos difieren
 * de la auditoría realizada previamente.
 */
/**
 * Verifica la identidad, el estado y los códigos actuales
 * de los productores involucrados.
 *
 * Cancela la operación si los documentos difieren
 * de la auditoría realizada previamente.
 */
function validarProductores(productores: PAS[]): void {

    for (const esperado of PRODUCTORES_INVOLUCRADOS) {

        const coincidencias = productores.filter(
            productor =>
                productor.matricula === esperado.matricula
        );

        const productor = coincidencias[0];

        if (coincidencias.length !== 1 || !productor) {

            throw new Error(
                `Cantidad inesperada de productores para ` +
                `la matrícula ${esperado.matricula}.`
            );
        }

        if (
            productor.id !== esperado.id ||
            productor.nombre !== esperado.nombre ||
            productor.estado !== "ACTIVO"
        ) {

            throw new Error(
                `El productor ${esperado.id} no coincide ` +
                "con la información auditada."
            );
        }

        const companiasATM = obtenerCompaniasATM(productor);

        const companiaATM = companiasATM[0];

        if (
            companiasATM.length !== 1 ||
            !companiaATM ||
            companiaATM.estado !== "PROPIO" ||
            companiaATM.codigos.length !== 1 ||
            companiaATM.codigos[0] !== esperado.codigoActual ||
            companiaATM.valorOriginal !== esperado.codigoActual
        ) {

            throw new Error(
                `Los códigos ATM de ${productor.nombre} ` +
                "no coinciden con la auditoría previa."
            );
        }
    }
}

/**
 * Verifica la titularidad de los códigos ATM en toda
 * la colección de productores.
 *
 * Se utiliza tanto para validar la situación inicial
 * como para comprobar el resultado proyectado.
 */
function validarTitularidad(
    productores: PAS[],
    titularidadEsperada: Record<string, string[]>
): void {

    for (const [codigo, titularesEsperados] of Object.entries(
        titularidadEsperada
    )) {

        const titularesEncontrados = productores.flatMap(
            productor =>
                obtenerCompaniasATM(productor)
                    .filter(compania =>
                        compania.codigos.some(
                            valor => valor.trim() === codigo
                        )
                    )
                    .map(() => productor.id)
        );

        const actuales = [...titularesEncontrados].sort();
        const esperados = [...titularesEsperados].sort();

        if (
            JSON.stringify(actuales) !==
            JSON.stringify(esperados)
        ) {

            throw new Error(
                `Titularidad inesperada para ATM ${codigo}. ` +
                `Esperados: ${esperados.join(", ") || "ninguno"}. ` +
                `Encontrados: ${actuales.join(", ") || "ninguno"}.`
            );
        }
    }
}

/**
 * Corrige un código propio de ATM preservando
 * la información original de la importación.
 *
 * Opcionalmente incorpora un subcódigo independiente,
 * sin modificar las relaciones con otras aseguradoras.
 */
function corregirCompaniasATM(
    productor: PAS,
    codigoCorrecto: string,
    subcodigo?: string
): CodigoAseguradora[] {

    const companias: CodigoAseguradora[] =
        productor.companias.map(compania => {

            if (compania.aseguradoraId !== ASEGURADORA_ID) {

                return compania;
            }

            const observacionCorreccion =
                "Código corregido según confirmación " +
                "comercial del 30/11/2026.";

            return {
                ...compania,
                codigos: [codigoCorrecto],
                estado: "PROPIO",
                observacion: [
                    compania.observacion,
                    observacionCorreccion
                ].filter(Boolean).join(" ")
            };
        });

    if (subcodigo) {

        companias.push({
            aseguradoraId: ASEGURADORA_ID,
            codigos: [subcodigo],
            estado: "SUBCODIGO",
            observacion:
                "Subcódigo confirmado comercialmente " +
                "el 30/11/2026."
        });
    }

    return companias;
}

/**
 * Construye el plan de actualización de los dos PAS
 * cuyos códigos ATM fueron informados incorrectamente.
 *
 * Conserva las versiones de Firestore para detectar
 * modificaciones concurrentes durante la aplicación.
 */
function construirPlan(
    productoresVersionados: PASVersionado[]
): PlanMigracionPAS {

    const correcciones = [
        {
            id: "excel-mat-85821",
            codigoCorrecto: "12898"
        },
        {
            id: "excel-mat-90401",
            codigoCorrecto: "11915",
            subcodigo: "13061"
        }
    ];

    return {
        altas: [],
        actualizaciones: correcciones.map(correccion => {

            const registro = productoresVersionados.find(
                elemento =>
                    elemento.productor.id === correccion.id
            );

            if (!registro) {

                throw new Error(
                    `Productor inexistente: ${correccion.id}`
                );
            }

            const companias = corregirCompaniasATM(
                registro.productor,
                correccion.codigoCorrecto,
                correccion.subcodigo
            );

            const productorResultante: PAS = {
                ...registro.productor,
                companias
            };

            if (!esPASValido(productorResultante)) {

                throw new Error(
                    `La corrección genera un PAS inválido: ` +
                    correccion.id
                );
            }

            return {
                id: correccion.id,
                cambios: {
                    companias
                },
                versionEsperada: registro.version
            };
        })
    };
}

/**
 * Proyecta el estado de la colección después de aplicar
 * las actualizaciones, sin realizar escrituras.
 */
function proyectarProductores(
    productores: PAS[],
    plan: PlanMigracionPAS
): PAS[] {

    return productores.map(productor => {

        const actualizacion = plan.actualizaciones.find(
            elemento => elemento.id === productor.id
        );

        if (!actualizacion) {

            return productor;
        }

        return {
            ...productor,
            ...actualizacion.cambios
        };
    });
}

/**
 * Presenta los códigos anteriores y los códigos
 * proyectados para cada productor modificado.
 */
function mostrarCambios(
    actuales: PAS[],
    proyectados: PAS[],
    plan: PlanMigracionPAS
): void {

    for (const actualizacion of plan.actualizaciones) {

        const anterior = actuales.find(
            productor => productor.id === actualizacion.id
        );

        const posterior = proyectados.find(
            productor => productor.id === actualizacion.id
        );

        if (!anterior || !posterior) {

            throw new Error(
                `No se pudo mostrar la corrección de ` +
                actualizacion.id
            );
        }

        console.log("\n========================================");
        console.log(anterior.nombre);
        console.log(`Matrícula: ${anterior.matricula}`);
        console.log("========================================");

        console.log("\nANTES:");

        console.dir(
            obtenerCompaniasATM(anterior),
            { depth: null }
        );

        console.log("\nDESPUÉS:");

        console.dir(
            obtenerCompaniasATM(posterior),
            { depth: null }
        );
    }
}

/**
 * Ejecuta la corrección controlada de códigos ATM.
 *
 * Por defecto funciona en modo simulación.
 * Requiere --aplicar para confirmar las actualizaciones
 * mediante una única operación atómica de Firestore.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("CORRECCIÓN DE CÓDIGOS ATM");
    console.log(
        APLICAR ? "MODO APLICACIÓN" : "MODO SIMULACIÓN"
    );
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(firestore);

    const versionados =
        await repository.obtenerTodosVersionados();

    const productores = versionados.map(
        registro => registro.productor
    );

    console.log(
        `\nProductores registrados: ${productores.length}`
    );

    // Validación de la situación inicial.
    validarProductores(productores);

    validarTitularidad(
        productores,
        TITULARIDAD_ACTUAL
    );

    // Construcción y validación del resultado proyectado.
    const plan = construirPlan(versionados);

    const proyectados = proyectarProductores(
        productores,
        plan
    );

    validarTitularidad(
        proyectados,
        TITULARIDAD_ESPERADA
    );

    mostrarCambios(
        productores,
        proyectados,
        plan
    );

    console.log("\n========================================");
    console.log("RESUMEN DE CORRECCIÓN");
    console.log("========================================");

    console.table({
        productoresActuales: productores.length,
        productoresProyectados: proyectados.length,
        altas: plan.altas.length,
        actualizaciones: plan.actualizaciones.length,
        codigosPropiosCorregidos: 2,
        subcodigosIncorporados: 1,
        conflictosProyectados: 0
    });

    console.log("\nValidaciones completadas correctamente.");

    if (!APLICAR) {

        console.log("\nSimulación finalizada.");
        console.log("No se realizaron escrituras en Firestore.");

        return;
    }

    // El repositorio valida las versiones y confirma
    // las dos actualizaciones de forma atómica.
    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("CORRECCIÓN APLICADA");
    console.log("========================================");

    console.table(resultado);

    // Verificación posterior a la confirmación del batch.
    const productoresFinales = await repository.obtenerTodos();

    validarTitularidad(
        productoresFinales,
        TITULARIDAD_ESPERADA
    );

    console.log("\nTitularidad final verificada correctamente.");
}

main().catch((error: unknown) => {

    console.error("\nERROR:", error);

    process.exitCode = 1;
});