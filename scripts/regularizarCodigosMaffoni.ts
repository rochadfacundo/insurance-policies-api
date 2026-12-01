
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.scripts.backup" });
dotenv.config();

import { FirebaseConfig } from "../src/config/firebaseConfig";
import { FirestorePASRepository } from "../src/repositories/firestorePASRepository";
import { PAS } from "../src/models/pas";
import { CodigoAseguradora } from "../src/models/aseguradora";
import {
    PASVersionado,
    PlanMigracionPAS
} from "../src/models/migracionPAS";
import { esPASValido } from "../src/validators/pasValidator";

// ============================================================
// CONFIGURACIÓN DE LA MIGRACIÓN
// ============================================================

const APLICAR = process.argv.includes("--aplicar");

const MAFFONI_ID = "excel-mat-104193";
const MATRICULA_MAFFONI = "104193";

const TOTAL_PAS_ESPERADO = 330;
const TOTAL_CODIGOS_ESPERADO = 724;
const TOTAL_VINCULACIONES_ESPERADO = 1144;

// ============================================================
// VALIDACIONES GENERALES
// ============================================================

/**
 * Normaliza nombres para comparar la identidad del productor
 * independientemente de tildes y espacios adicionales.
 */
function normalizarNombre(nombre: string): string {

    return nombre
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim()
        .replace(/\s+/g, " ")
        .toUpperCase();
}

/**
 * Obtiene la cantidad total de códigos comerciales registrados.
 *
 * Las vinculaciones sin códigos informados no incrementan
 * este contador.
 */
function contarCodigos(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.reduce(
                (subtotal, compania) =>
                    subtotal + compania.codigos.length,
                0
            ),
        0
    );
}

/**
 * Obtiene la cantidad total de vinculaciones con aseguradoras,
 * incluyendo aquellas que todavía no poseen códigos informados.
 */
function contarVinculaciones(productores: PAS[]): number {

    return productores.reduce(
        (total, productor) =>
            total + productor.companias.length,
        0
    );
}

/**
 * Verifica la consistencia del estado inicial de la colección.
 *
 * Si se realizaron otras migraciones desde la última auditoría,
 * se interrumpe el procedimiento para revisar las cantidades.
 */
function validarEstadoInicial(productores: PAS[]): void {

    if (productores.length !== TOTAL_PAS_ESPERADO) {

        throw new Error(
            `Cantidad inesperada de PAS: ${productores.length}.`
        );
    }

    if (contarCodigos(productores) !== TOTAL_CODIGOS_ESPERADO) {

        throw new Error(
            "La cantidad inicial de códigos comerciales cambió."
        );
    }

    if (
        contarVinculaciones(productores) !==
        TOTAL_VINCULACIONES_ESPERADO
    ) {

        throw new Error(
            "La cantidad inicial de vinculaciones cambió."
        );
    }
}

/**
 * Comprueba que cada código comercial se encuentre registrado
 * una sola vez dentro de su aseguradora.
 *
 * La validación contempla tanto duplicidades internas como
 * asignaciones simultáneas a diferentes productores.
 */
function validarCodigosComerciales(productores: PAS[]): void {

    const titulares = new Map<string, string>();

    for (const productor of productores) {

        for (const compania of productor.companias) {

            for (const codigo of compania.codigos) {

                const clave =
                    `${compania.aseguradoraId}:${codigo.trim()}`;

                const titularAnterior = titulares.get(clave);

                if (titularAnterior !== undefined) {

                    throw new Error(
                        `Código comercial duplicado: ${clave}. ` +
                        `Productores: ${titularAnterior} y ` +
                        `${productor.id}.`
                    );
                }

                titulares.set(clave, productor.id);
            }
        }
    }
}

// ============================================================
// VALIDACIÓN DE MAFFONI
// ============================================================

/**
 * Recupera el documento versionado de Maffoni y verifica
 * su identidad y configuración comercial actual.
 *
 * La migración no debe alterar su relación con la ejecutiva
 * ni establecer dependencias organizativas.
 */
function obtenerMaffoni(
    registros: PASVersionado[]
): PASVersionado {

    const coincidencias = registros.filter(
        registro =>
            registro.productor.matricula === MATRICULA_MAFFONI
    );

    const registro = coincidencias[0];

    if (coincidencias.length !== 1 || !registro) {

        throw new Error(
            "No se encontró una matrícula única para Maffoni."
        );
    }

    const productor = registro.productor;

    if (
        productor.id !== MAFFONI_ID ||
        normalizarNombre(productor.nombre) !== "MAFFONI GERARDO" ||
        productor.estado !== "ACTIVO" ||
        productor.vinculo !== "DIRECTO" ||
        productor.ejecutivaId !== "claudia-andrade" ||
        productor.tipoGestion !== "EJECUTIVA_ASIGNADA" ||
        productor.productorSuperiorId !== null
    ) {

        throw new Error(
            "La identidad o gestión comercial de Maffoni cambió."
        );
    }

    return registro;
}

/**
 * Recupera la única vinculación existente para una aseguradora.
 *
 * Esta condición corresponde al estado anterior a la migración
 * y permite detectar modificaciones inesperadas o reejecuciones.
 */
function obtenerCompania(
    productor: PAS,
    aseguradoraId: string
): CodigoAseguradora {

    const coincidencias = productor.companias.filter(
        compania => compania.aseguradoraId === aseguradoraId
    );

    const compania = coincidencias[0];

    if (coincidencias.length !== 1 || !compania) {

        throw new Error(
            `Vinculación inicial inesperada: ${aseguradoraId}.`
        );
    }

    return compania;
}

/**
 * Comprueba que una vinculación contenga exclusivamente
 * el código comercial y estado esperados.
 */
function validarCodigoExistente(
    compania: CodigoAseguradora,
    codigo: string,
    estado: CodigoAseguradora["estado"]
): void {

    if (
        compania.estado !== estado ||
        compania.codigos.length !== 1 ||
        compania.codigos[0] !== codigo
    ) {

        throw new Error(
            `Estado inicial inesperado para ` +
            `${compania.aseguradoraId} - ${codigo}.`
        );
    }
}

/**
 * Verifica que los códigos comerciales a incorporar no estén
 * asignados previamente a ningún documento de la colección.
 *
 * También comprueba que el código institucional de Mercantil
 * permanezca sin asignar, conforme a la auditoría realizada.
 */
function validarCodigosDisponibles(
    productores: PAS[]
): void {

    const codigosEsperados = [
        {
            aseguradoraId: "mercantil-andina",
            codigo: "17236"
        },
        {
            aseguradoraId: "mercantil-andina",
            codigo: "99367"
        },
        {
            aseguradoraId: "rio-uruguay",
            codigo: "17280"
        }
    ];

    for (const esperado of codigosEsperados) {

        const titulares = productores.filter(productor =>

            productor.companias.some(compania =>

                compania.aseguradoraId ===
                    esperado.aseguradoraId &&

                compania.codigos.some(
                    codigo => codigo.trim() === esperado.codigo
                )
            )
        );

        if (titulares.length > 0) {

            throw new Error(
                `El código ${esperado.aseguradoraId} - ` +
                `${esperado.codigo} ya se encuentra asignado.`
            );
        }
    }
}

// ============================================================
// CONSTRUCCIÓN DE LA MIGRACIÓN
// ============================================================

/**
 * Conserva observaciones anteriores y agrega información
 * sobre las verificaciones técnicas y comerciales realizadas.
 */
function agregarObservacion(
    anterior: string | undefined,
    nueva: string
): string {

    return [anterior?.trim(), nueva]
        .filter(Boolean)
        .join(" | ");
}

/**
 * Construye las vinculaciones comerciales definitivas de Maffoni.
 *
 * Mercantil:
 * - Se incorpora el código propio 17236.
 * - No se incorpora el institucional 99367 porque no registra
 *   pólizas vigentes en la auditoría realizada.
 *
 * Río Uruguay:
 * - Se incorpora el código propio 17280.
 * - Se conserva el institucional 13610 como SUBCODIGO,
 *   debido a la existencia de cartera perteneciente a Maffoni,
 *   confirmada comercialmente el 01/12/2026.
 *
 * ATM:
 * - Se conserva íntegramente la vinculación existente.
 */
function construirCompanias(
    productor: PAS
): CodigoAseguradora[] {

    if (productor.companias.length !== 3) {

        throw new Error(
            "La cantidad inicial de compañías de Maffoni cambió."
        );
    }

    const mercantil = obtenerCompania(
        productor,
        "mercantil-andina"
    );

    const rus = obtenerCompania(
        productor,
        "rio-uruguay"
    );

    const atm = obtenerCompania(
        productor,
        "atm"
    );

    if (
        mercantil.estado !== "REVISAR" ||
        mercantil.codigos.length !== 0 ||
        mercantil.valorOriginal !== "SUB99367/ 17236"
    ) {

        throw new Error(
            "La vinculación inicial de Mercantil cambió."
        );
    }

    validarCodigoExistente(rus, "13610", "PROPIO");
    validarCodigoExistente(atm, "10147", "PROPIO");

    const mercantilRegularizado: CodigoAseguradora = {
        ...mercantil,
        codigos: ["17236"],
        estado: "PROPIO",
        observacion:
            "Código propio verificado mediante API el 30/11/2026. " +
            "Registra 10 pólizas vigentes. El código institucional " +
            "99367 no registra pólizas vigentes."
    };

    const rusPropio: CodigoAseguradora = {
        aseguradoraId: "rio-uruguay",
        codigos: ["17280"],
        estado: "PROPIO",
        observacion:
            "Código propio identificado en el catálogo de RUS. " +
            "Sin cartera registrada durante el período auditado " +
            "del 30/11/2025 al 30/11/2026."
    };

    const rusInstitucional: CodigoAseguradora = {
        ...rus,
        estado: "SUBCODIGO",
        observacion: agregarObservacion(
            rus.observacion,
            "Código institucional de Técnica y Servicios. " +
            "Las tres pólizas vigentes detectadas en la auditoría " +
            "pertenecen a Maffoni, según confirmación comercial " +
            "del 01/12/2026."
        )
    };

    return [
        mercantilRegularizado,
        rusPropio,
        rusInstitucional,
        atm
    ];
}

/**
 * Construye el plan de actualización versionada.
 *
 * No se crean ni eliminan productores. El único campo
 * comercial modificado es el array de compañías de Maffoni.
 */
function construirPlan(
    registro: PASVersionado,
    companias: CodigoAseguradora[]
): PlanMigracionPAS {

    const productorResultante: PAS = {
        ...registro.productor,
        companias
    };

    if (!esPASValido(productorResultante)) {

        throw new Error(
            "La regularización genera un documento PAS inválido."
        );
    }

    return {
        altas: [],
        actualizaciones: [
            {
                id: registro.productor.id,
                cambios: {
                    companias
                },
                versionEsperada: registro.version
            }
        ]
    };
}

// ============================================================
// VALIDACIÓN DE LA PROYECCIÓN
// ============================================================

/**
 * Proyecta el estado de la colección después de la migración
 * sin realizar escrituras en Firestore.
 */
function proyectarProductores(
    productores: PAS[],
    companias: CodigoAseguradora[]
): PAS[] {

    return productores.map(productor =>

        productor.id === MAFFONI_ID

            ? {
                ...productor,
                companias
            }

            : productor
    );
}

/**
 * Comprueba que la migración produzca exclusivamente
 * las variaciones comerciales previstas.
 */
function validarProyeccion(productores: PAS[]): void {

    if (productores.length !== TOTAL_PAS_ESPERADO) {

        throw new Error(
            "La migración altera la cantidad de productores."
        );
    }

    if (
        contarCodigos(productores) !==
        TOTAL_CODIGOS_ESPERADO + 2
    ) {

        throw new Error(
            "La cantidad proyectada de códigos es incorrecta."
        );
    }

    if (
        contarVinculaciones(productores) !==
        TOTAL_VINCULACIONES_ESPERADO + 1
    ) {

        throw new Error(
            "La cantidad proyectada de vinculaciones es incorrecta."
        );
    }

    validarCodigosComerciales(productores);
}

// ============================================================
// PRESENTACIÓN DE RESULTADOS
// ============================================================

/**
 * Presenta el estado comercial anterior y posterior,
 * junto con las cantidades proyectadas de la colección.
 */
function mostrarPlan(
    productor: PAS,
    companias: CodigoAseguradora[],
    productores: PAS[],
    proyectados: PAS[]
): void {

    console.log("\n========================================");
    console.log("PRODUCTOR:", productor.nombre);
    console.log("ID:", productor.id);
    console.log("MATRÍCULA:", productor.matricula);
    console.log("========================================");

    console.log("\nCOMPAÑÍAS ACTUALES:");

    console.dir(productor.companias, { depth: null });

    console.log("\nCOMPAÑÍAS PROYECTADAS:");

    console.dir(companias, { depth: null });

    console.log("\nRESUMEN DE LA MIGRACIÓN:");

    console.table([
        {
            indicador: "Productores",
            actual: productores.length,
            proyectado: proyectados.length
        },
        {
            indicador: "Códigos comerciales",
            actual: contarCodigos(productores),
            proyectado: contarCodigos(proyectados)
        },
        {
            indicador: "Vinculaciones",
            actual: contarVinculaciones(productores),
            proyectado: contarVinculaciones(proyectados)
        }
    ]);

    console.log("Altas: 0");
    console.log("Actualizaciones: 1");
    console.log("Total de operaciones: 1");
}

// ============================================================
// EJECUCIÓN PRINCIPAL
// ============================================================

/**
 * Ejecuta la regularización comercial de Maffoni.
 *
 * Por defecto funciona en modo simulación.
 * La persistencia requiere el argumento explícito --aplicar.
 */
async function main(): Promise<void> {

    console.log("========================================");
    console.log("REGULARIZACIÓN CÓDIGOS MAFFONI");
    console.log(
        "MODO:",
        APLICAR ? "APLICACIÓN" : "SIMULACIÓN"
    );
    console.log("========================================");

    const firestore = FirebaseConfig.getFirestore();

    const repository = new FirestorePASRepository(
        firestore
    );

    const registros =
        await repository.obtenerTodosVersionados();

    const productores = registros.map(
        registro => registro.productor
    );

    validarEstadoInicial(productores);
    validarCodigosComerciales(productores);

    const registroMaffoni = obtenerMaffoni(registros);

    validarCodigosDisponibles(productores);

    const companias = construirCompanias(
        registroMaffoni.productor
    );

    const plan = construirPlan(
        registroMaffoni,
        companias
    );

    const proyectados = proyectarProductores(
        productores,
        companias
    );

    validarProyeccion(proyectados);

    mostrarPlan(
        registroMaffoni.productor,
        companias,
        productores,
        proyectados
    );

    if (!APLICAR) {

        console.log("\n========================================");
        console.log("SIMULACIÓN FINALIZADA CORRECTAMENTE");
        console.log("No se realizaron escrituras en Firestore.");
        console.log("========================================");

        return;
    }

    const resultado = await repository.aplicarMigracion(plan);

    console.log("\n========================================");
    console.log("MIGRACIÓN APLICADA");
    console.log("========================================");

    console.table([resultado]);

    console.log(
        "\nEjecutar las auditorías generales para verificar " +
        "el estado final de la colección."
    );
}

main().catch(error => {

    console.error(
        "Error durante la regularización de Maffoni:",
        error
    );

    process.exitCode = 1;
});
